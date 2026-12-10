const iniciar = async () => {
  const porId = (id) => document.getElementById(id);
  const config = window.LAB_CONFIG;
  const estado = porId('estado');
  const visor = porId('vista');
  const video = porId('camara');
  const analizar = porId('analizar');
  const modoAnalisis = porId('modo-analisis');
  const camara = porId('abrir-camara');
  const capturar = porId('capturar');
  const sesion = porId('sesion');
  const resultado = porId('resultado');
  const buscar = porId('buscar');
  const guia = porId('guia');
  const avisoAnalisis = porId('aviso-analisis');
  const redirectUri = location.origin + '/';
  let foto;
  let revisionFoto = 0;
  let urlFoto;
  let stream;
  let token;
  let fichas = [];

  function base64url(bytes) {
    return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  }

  async function autenticacion() {
    if (!config.cognito) {
      try {
        const respuesta = await fetch('/estado');
        const datos = await respuesta.json();
        porId('modo').textContent = datos.modo === 'bedrock'
          ? 'Análisis de imágenes con Amazon Nova Lite.'
          : 'Vista previa local. Usa el modo Bedrock para identificar una foto.';
        porId('selector-modo').hidden = datos.modo !== 'bedrock';
      } catch {
        porId('modo').textContent = 'No se pudo consultar el modo de análisis.';
      }
      return;
    }
    porId('modo').textContent = 'Inicia sesión para analizar una imagen.';
    const callback = new URL(location.href);
    const code = callback.searchParams.get('code');
    if (code || callback.searchParams.has('error')) {
      history.replaceState(null, '', '/');
      const pendiente = JSON.parse(sessionStorage.getItem('lab-auth') || 'null');
      sessionStorage.removeItem('lab-auth');
      try {
        if (!code || !pendiente || pendiente.state !== callback.searchParams.get('state')) {
          throw new Error('Sesión de acceso inválida.');
        }
        const respuesta = await fetch(config.cognito + '/oauth2/token', {
          method: 'POST',
          body: new URLSearchParams({
            grant_type: 'authorization_code', code, client_id: config.cliente,
            redirect_uri: redirectUri, code_verifier: pendiente.verifier,
          }),
        });
        if (!respuesta.ok) throw new Error('No se pudo iniciar sesión.');
        const datos = await respuesta.json();
        token = datos.access_token;
        porId('modo').textContent = 'Sesión iniciada. Las fotos de escaneo no se guardan en la aplicación.';
      } catch {
        estado.textContent = 'No se pudo iniciar sesión. Vuelve a intentarlo.';
      }
    }
    sesion.hidden = false;
    sesion.textContent = token ? 'Cerrar sesión' : 'Iniciar sesión';
    sesion.addEventListener('click', async () => {
      try {
        if (token) {
          location.assign(config.cognito + '/logout?' + new URLSearchParams({
            client_id: config.cliente, logout_uri: redirectUri,
          }));
          return;
        }
        const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
        const state = base64url(crypto.getRandomValues(new Uint8Array(16)));
        const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
        sessionStorage.setItem('lab-auth', JSON.stringify({ verifier, state }));
        location.assign(config.cognito + '/oauth2/authorize?' + new URLSearchParams({
          client_id: config.cliente, response_type: 'code', redirect_uri: redirectUri,
          state, code_challenge: base64url(new Uint8Array(hash)), code_challenge_method: 'S256',
          scope: 'openid labvisor/analizar',
        }));
      } catch {
        estado.textContent = 'No se pudo iniciar el acceso.';
      }
    });
  }

  function cerrarCamara() {
    stream?.getTracks().forEach((track) => track.stop());
    stream = undefined;
    video.srcObject = null;
    video.hidden = true;
    capturar.hidden = true;
    camara.textContent = 'Usar cámara';
    visor.hidden = !foto;
    porId('indicacion').hidden = Boolean(foto);
  }

  async function prepararFoto(archivo) {
    const revision = ++revisionFoto;
    cerrarCamara();
    resultado.hidden = true;
    foto = undefined;
    analizar.disabled = true;
    visor.hidden = true;
    porId('indicacion').hidden = false;
    try {
      if (!archivo || !['image/jpeg', 'image/png'].includes(archivo.type) || archivo.size > 20 * 1024 * 1024) {
        throw new Error();
      }
      const imagen = await createImageBitmap(archivo);
      const lienzo = document.createElement('canvas');
      const escala = Math.min(1, 1080 / Math.max(imagen.width, imagen.height));
      lienzo.width = Math.max(1, Math.round(imagen.width * escala));
      lienzo.height = Math.max(1, Math.round(imagen.height * escala));
      const contexto = lienzo.getContext('2d');
      contexto.fillStyle = '#fff';
      contexto.fillRect(0, 0, lienzo.width, lienzo.height);
      contexto.drawImage(imagen, 0, 0, lienzo.width, lienzo.height);
      imagen.close();
      const comprimida = await new Promise((resolve) => lienzo.toBlob(resolve, 'image/jpeg', 0.82));
      if (revision !== revisionFoto) return;
      if (!comprimida || comprimida.size > 1024 * 1024) throw new Error();
      foto = comprimida;
      if (urlFoto) URL.revokeObjectURL(urlFoto);
      urlFoto = URL.createObjectURL(foto);
      visor.src = urlFoto;
      visor.hidden = false;
      porId('indicacion').hidden = true;
      analizar.disabled = false;
      estado.textContent = 'Foto lista para analizar.';
    } catch {
      if (revision !== revisionFoto) return;
      estado.textContent = 'Selecciona una foto JPEG o PNG válida de hasta 20 MiB.';
    }
  }

  porId('archivo').addEventListener('change', (evento) => {
    const archivo = evento.target.files[0];
    if (archivo) void prepararFoto(archivo);
    evento.target.value = '';
  });

  camara.addEventListener('click', async () => {
    if (stream) { cerrarCamara(); return; }
    camara.disabled = true;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } } });
      visor.hidden = true;
      porId('indicacion').hidden = true;
      video.srcObject = stream;
      video.hidden = false;
      capturar.hidden = false;
      camara.textContent = 'Cerrar cámara';
      estado.textContent = '';
    } catch {
      estado.textContent = 'No se pudo abrir la cámara. Puedes cargar una foto.';
    } finally {
      camara.disabled = false;
    }
  });

  capturar.addEventListener('click', () => {
    if (!video.videoWidth) return;
    const lienzo = document.createElement('canvas');
    lienzo.width = video.videoWidth;
    lienzo.height = video.videoHeight;
    lienzo.getContext('2d').drawImage(video, 0, 0);
    lienzo.toBlob((imagen) => void prepararFoto(imagen), 'image/jpeg', 0.85);
  });
  window.addEventListener('pagehide', cerrarCamara);
  avisoAnalisis.addEventListener('close', () => analizar.focus());

  analizar.addEventListener('click', async () => {
    if (config.cognito && !token) {
      estado.textContent = 'Inicia sesión para analizar la foto.';
      return;
    }
    const seleccion = foto;
    const usarReferencias = !porId('selector-modo').hidden && modoAnalisis.value === 'analizar-con-referencias';
    const ruta = usarReferencias ? '/analizar-con-referencias' : '/analizar';
    const modoUsado = usarReferencias ? 'Con referencias' : 'Solo foto';
    analizar.disabled = true;
    resultado.hidden = true;
    estado.textContent = 'Procesando imagen…';
    try {
      const headers = { 'Content-Type': 'image/jpeg' };
      if (token) headers.Authorization = 'Bearer ' + token;
      const respuesta = await fetch(config.api + ruta, {
        method: 'POST', headers, body: seleccion,
      });
      const datos = await respuesta.json();
      if (foto !== seleccion) return;
      if (respuesta.status === 401) {
        token = undefined;
        sesion.textContent = 'Iniciar sesión';
        throw new Error('La sesión venció. Vuelve a iniciar sesión.');
      }
      if (!respuesta.ok) throw new Error(datos.mensaje || 'No se pudo analizar la foto.');
      if (datos.estado === 'identificado') {
        const ficha = datos.ficha;
        const abrirFicha = botonGuia(ficha);
        resultado.replaceChildren(contenidoFicha(ficha), abrirFicha);
        resultado.hidden = false;
        estado.textContent = modoUsado + ' · ' + ficha.nombre;
        abrirFicha.focus();
        mostrarGuia(ficha);
      } else if (datos.estado === 'vista_previa') {
        estado.textContent = 'La foto llegó a la API local. El modo de vista previa no consulta Bedrock.';
      } else if (datos.estado === 'no_identificado') {
        estado.textContent = '';
        avisoAnalisis.showModal();
      } else {
        throw new Error('No se recibió un resultado de análisis. Vuelve a intentarlo.');
      }
    } catch (error) {
      if (foto === seleccion) estado.textContent = error.message;
    } finally {
      if (foto === seleccion) analizar.disabled = !foto;
    }
  });

  function mostrarGuia(ficha) {
    const fichaCatalogo = fichas.find((item) => item.instrumento_id === ficha.instrumento_id);
    porId('guia-titulo').textContent = ficha.nombre;
    porId('guia-categoria').textContent = ficha.categoria;
    const imagen = porId('guia-foto');
    imagen.hidden = !/^\d{2}$/.test(ficha.foto);
    if (!imagen.hidden) imagen.src = 'fotos/' + ficha.foto + '.jpg';
    const secciones = [
      ['Usos habituales', fichaCatalogo?.uso || ficha.uso],
      ['Cómo se usa', fichaCatalogo?.como_se_usa || ficha.como_se_usa],
      ['Qué debes saber', fichaCatalogo?.detalle_estudiante || ficha.detalle_estudiante],
    ];
    porId('guia-detalles').replaceChildren(...secciones.filter(([, texto]) => texto).map(([titulo, texto]) => {
      const seccion = document.createElement('section');
      const encabezado = document.createElement('h3');
      encabezado.textContent = titulo;
      const parrafo = document.createElement('p');
      parrafo.textContent = texto;
      seccion.append(encabezado, parrafo);
      return seccion;
    }));
    if (!guia.open) guia.showModal();
  }

  function botonGuia(ficha) {
    const boton = document.createElement('button');
    boton.type = 'button';
    boton.className = 'boton-guia';
    boton.textContent = 'Ver guía de uso';
    boton.setAttribute('aria-label', 'Ver guía de uso de ' + ficha.nombre);
    boton.setAttribute('aria-haspopup', 'dialog');
    boton.setAttribute('aria-controls', 'guia');
    boton.addEventListener('click', () => mostrarGuia(ficha));
    return boton;
  }

  function contenidoFicha(ficha) {
    const contenido = document.createElement('div');
    const titulo = document.createElement('h3');
    titulo.textContent = ficha.nombre;
    contenido.append(titulo);
    for (const texto of [ficha.categoria, ficha.uso, ficha.precauciones].filter(Boolean)) {
      const parrafo = document.createElement('p');
      parrafo.textContent = texto;
      contenido.append(parrafo);
    }
    return contenido;
  }

  function mostrarCatalogo() {
    const normalizar = (texto) => texto.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '');
    const consulta = normalizar(buscar.value.trim());
    const coincidencias = fichas.filter((ficha) => normalizar(ficha.nombre + ' ' + ficha.categoria).includes(consulta));
    porId('fichas').replaceChildren(...coincidencias.map((ficha) => {
      const tarjeta = document.createElement('article');
      tarjeta.className = 'ficha';
      if (/^\d{2}$/.test(ficha.foto)) {
        const img = new Image();
        img.src = 'fotos/' + ficha.foto + '.jpg';
        img.alt = ficha.nombre;
        img.loading = 'lazy';
        tarjeta.append(img);
      }
      const contenido = contenidoFicha(ficha);
      contenido.append(botonGuia(ficha));
      tarjeta.append(contenido);
      return tarjeta;
    }));
    porId('estado-catalogo').textContent = coincidencias.length ? '' : 'No hay instrumentos que coincidan.';
  }

  buscar.addEventListener('input', mostrarCatalogo);
  void autenticacion();
  try {
    const respuesta = await fetch(config.api + '/catalogo');
    if (!respuesta.ok) throw new Error();
    fichas = await respuesta.json();
    mostrarCatalogo();
  } catch {
    porId('estado-catalogo').textContent = 'No se pudo cargar el catálogo. Recarga la página.';
  }
};

void iniciar();
