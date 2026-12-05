# LabVisor con Amazon Nova Lite

Aplicación para identificar seis instrumentos de laboratorio con una foto. Usa el catálogo y las imágenes de referencia del documento «clasifi herramientas.docx». Nova Lite en Amazon Bedrock devuelve un identificador. LabVisor recupera el nombre y la ficha de su catálogo. Las descripciones de uso son borradores que puede revisar el laboratorio.

Cuando se reconoce un instrumento, el escáner abre su guía con usos habituales, pasos de uso y detalles para estudiantes. En el catálogo, **Ver guía** abre la misma ficha, incluso en vista previa local.

## Probar en Windows

Abre PowerShell en la carpeta que contiene `local.py`. Para abrir el sitio y el catálogo sin consultar AWS:

```powershell
python local.py
```

Para habilitar el reconocimiento desde tu laptop, usa Python 3.10 o posterior, AWS CLI y un perfil de AWS con permiso `bedrock:InvokeModel` para Nova Lite en `us-east-1`. Si tu perfil ya está autenticado, puedes usarlo directamente. Para un perfil nombrado, configura `$env:AWS_PROFILE` en la terminal. Si usas credenciales de la consola y tu identidad admite el flujo de desarrollo local, puedes autenticarte con `aws login --region us-east-1` (AWS CLI 2.32 o posterior). Si tu cuenta usa IAM Identity Center, usa `aws sso login --profile NOMBRE` con un perfil SSO ya configurado.

```powershell
aws sts get-caller-identity --region us-east-1 --query 'length(Arn) > `0`' --output text
python -m pip install -r requirements-local.txt
python local.py --bedrock
```

Si tienes la versión anterior abierta en esa misma dirección, detén su servidor con Ctrl+C. Abre <http://localhost:8000>, carga una foto en **Analizar** y comprueba la ficha resultante. Las solicitudes de análisis en este modo consultan Bedrock bajo demanda con tu cuenta. Los permisos del Playground y del perfil de AWS CLI pueden ser distintos.

En **Modo de análisis**, elige **Solo la foto seleccionada** para usar el flujo original o **Foto seleccionada y seis referencias** para enviar a Nova Lite los seis JPEG de `web/fotos` etiquetados con sus identificadores del catálogo, seguidos de la foto seleccionada. Para comparar, carga una foto nueva, analiza en un modo y vuelve a pulsar **Analizar** con el otro modo sin cambiar la foto. Ambos admiten las seis clases del catálogo y `no_identificado`. El entrenamiento de Bedrock queda para una etapa posterior.

| Archivo de ejemplo | Identificador esperado |
|---|---|
| `web/fotos/08.jpg` | `matraz_erlenmeyer` |
| `web/fotos/30.jpg` | `matraz_aforado` |
| `web/fotos/18.jpg` | `vaso_precipitados` |
| Imagen con un instrumento fuera del catálogo | `no_identificado` |

La respuesta se compara con los identificadores admitidos. Una identificación válida sigue siendo una predicción del modelo. Las seis fotos sirven para comprobar la demo.

## Publicar en AWS con SAM

Confirma tus créditos, instala AWS SAM CLI y autentica AWS CLI con un perfil autorizado para desplegar. El despliegue crea los recursos del sitio en `us-east-1`.

```powershell
sam validate --lint
sam build
sam deploy --guided --region us-east-1 --stack-name labvisor
python publicar.py
```

Cuando SAM solicite `CognitoPrefix`, escoge un prefijo único en la región. El script de publicación inserta las fichas que falten en DynamoDB, sube el sitio a S3 e imprime su URL de CloudFront. Después, crea tu usuario de prueba desde el grupo de usuarios de Cognito. El catálogo es público. El análisis en la web desplegada requiere un usuario invitado.

Las fichas del catálogo general y el contenido de las guías salen de `api/catalogo.json`. Para publicar un cambio en los textos de las guías, vuelve a desplegar la Lambda con SAM. En un reconocimiento en AWS, Lambda consulta DynamoDB para recuperar los demás campos de la ficha y usa el JSON si esa consulta falla.

La Lambda usa un permiso limitado al modelo `amazon.nova-lite-v1:0`. Registra códigos de error en CloudWatch. Las fotos de cada escaneo viajan a la API y a Bedrock y la aplicación no las guarda. Para retirar el stack, conserva los datos necesarios, vacía el bucket del sitio y ejecuta `sam delete`.

### Activar el modelo entrenado

Cuando el trabajo de ajuste fino termine, crea un despliegue bajo demanda en Bedrock en `us-east-1`. Espera el estado `Active` y usa el ARN del despliegue en el parámetro `CustomModelDeploymentArn` al actualizar el mismo stack con SAM. Conserva el valor de `CognitoPrefix`. El parámetro configura el modelo de la Lambda y limita su permiso de invocación al despliegue seleccionado. Para volver al modelo base, actualiza el stack con `CustomModelDeploymentArn` vacío.
