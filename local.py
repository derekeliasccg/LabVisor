import argparse
import base64
import importlib.util
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from api.app import CATALOGO, MAX_BYTES, analizar, lambda_handler, respuesta

WEB = Path(__file__).with_name('web')


class Handler(SimpleHTTPRequestHandler):
    referencias = ()

    def do_GET(self):
        if self.path in {'/catalogo', '/estado'}:
            self.enviar(lambda_handler({'routeKey': f'GET {self.path}'}, None))
            return
        super().do_GET()

    def do_POST(self):
        if self.path not in {'/analizar', '/analizar-con-referencias'}:
            self.send_error(404)
            return
        if self.path == '/analizar-con-referencias' and not self.referencias:
            self.enviar(respuesta(404, {'mensaje': 'Las referencias requieren iniciar LabVisor con --bedrock.'}))
            return

        longitud = self.headers.get('Content-Length', '')
        if not longitud.isdecimal() or len(longitud) > 10 or int(longitud) > MAX_BYTES:
            self.enviar(respuesta(413, {'mensaje': 'La foto supera 1 MiB.'}))
            return

        foto = self.rfile.read(int(longitud))
        evento = {
            'routeKey': 'POST /analizar',
            'isBase64Encoded': True,
            'body': base64.b64encode(foto).decode('ascii'),
        }
        if self.path == '/analizar-con-referencias':
            self.enviar(analizar(evento, 'bedrock', self.referencias))
        else:
            self.enviar(lambda_handler(evento, None))

    def enviar(self, resultado):
        self.send_response(resultado['statusCode'])
        for nombre, valor in resultado['headers'].items():
            self.send_header(nombre, valor)
        self.end_headers()
        self.wfile.write(resultado['body'].encode('utf-8'))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='Ejecuta LabVisor en localhost.')
    parser.add_argument('--bedrock', action='store_true', help='Invoca Bedrock con las credenciales de AWS locales.')
    args = parser.parse_args()
    if args.bedrock and importlib.util.find_spec('boto3') is None:
        parser.error('Instala boto3 con python -m pip install -r requirements-local.txt.')
    os.environ['LAB_MODO'] = 'bedrock' if args.bedrock else 'vista_previa'
    if args.bedrock:
        try:
            Handler.referencias = tuple(
                (ficha['instrumento_id'], (WEB / 'fotos' / f"{ficha['foto']}.jpg").read_bytes())
                for ficha in CATALOGO
            )
        except OSError:
            parser.error('Verifica que las seis fotos del catálogo estén en web/fotos.')
    server = ThreadingHTTPServer(('127.0.0.1', 8000), partial(
        Handler, directory=WEB,
    ))
    print('Abre http://localhost:8000', flush=True)
    server.serve_forever()
