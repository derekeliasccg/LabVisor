"""Publica los archivos web y crea solo las fichas ausentes de DynamoDB."""
import argparse
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

BASE = Path(__file__).resolve().parent


def aws(*args):
    return subprocess.run(
        ('aws', '--no-cli-pager', *args), check=True, text=True, encoding='utf-8',
        stdout=subprocess.PIPE, stderr=subprocess.PIPE,
    ).stdout


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--stack', default='labvisor')
    parser.add_argument('--region', default='us-east-1')
    args = parser.parse_args()
    region = ('--region', args.region)

    salida = aws('cloudformation', 'describe-stacks', '--stack-name', args.stack, *region, '--output', 'json')
    valores = {o['OutputKey']: o['OutputValue'] for o in json.loads(salida)['Stacks'][0]['Outputs']}
    fichas = json.loads((BASE / 'api' / 'catalogo.json').read_text(encoding='utf-8'))

    with TemporaryDirectory() as temporal:
        temporal = Path(temporal)
        item_path = temporal / 'ficha.json'
        for ficha in fichas:
            item_path.write_text(json.dumps({k: {'S': v} for k, v in ficha.items()}), encoding='utf-8')
            try:
                aws('dynamodb', 'put-item', '--table-name', valores['Tabla'], '--item', 'file://' + str(item_path),
                    '--condition-expression', 'attribute_not_exists(instrumento_id)', *region)
            except subprocess.CalledProcessError as error:
                if 'ConditionalCheckFailedException' not in error.stderr:
                    raise

        config = temporal / 'config.js'
        datos = {'api': valores['ApiUrl'], 'cognito': valores['CognitoUrl'], 'cliente': valores['ClientId']}
        config.write_text('window.LAB_CONFIG = Object.freeze(' + json.dumps(datos) + ');\n', encoding='utf-8')
        destino = 's3://' + valores['Bucket']
        aws('s3', 'sync', str(BASE / 'web'), destino, '--exclude', 'config.js', *region)
        aws('s3', 'cp', str(config), destino + '/config.js', '--cache-control', 'no-store', *region)
    print(valores['Sitio'])


if __name__ == '__main__':
    try:
        main()
    except subprocess.CalledProcessError as exc:
        raise SystemExit(exc.stderr or str(exc)) from exc
