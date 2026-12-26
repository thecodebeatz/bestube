# BesTube

Un sitio con cara de YouTube que solo muestra canales aprobados por los papás. Es estático (GitHub Pages o S3), recomienda con un algoritmo que corre en el navegador y guarda todo en el dispositivo.

## Probarlo en el computador

```bash
npm install
BESTUBE_DEMO=1 npm run dev     # canales inventados, los videos no se reproducen
```

Con videos reales:

```bash
YT_API_KEY=tu_clave npm run catalog
npm run dev
```

## Publicarlo

1. **Clave de YouTube.** En [Google Cloud](https://console.cloud.google.com/) crea un proyecto, activa **YouTube Data API v3** y crea una clave de API. Restríngela a esa API. Es gratis; cada actualización gasta unas 220 de las 10.000 unidades diarias.
2. **Secreto.** En el repositorio: *Settings → Secrets and variables → Actions*, con el nombre `YT_API_KEY`.
3. **Pages.** *Settings → Pages → Source: GitHub Actions*.
4. Sube a `main`. El catálogo se actualiza solo cada 6 horas.

Con Pages gratis el repositorio es público: no pongas nombres ni datos del niño.

**S3:** corre `npm run catalog && npm run build` y sube `dist/`. El sitio debe servirse por HTTPS (por ejemplo, con CloudFront): el PIN y la instalación en el celular lo necesitan. No configures `Referrer-Policy: no-referrer` ni `same-origin`, porque el player falla con el error 153.

## Canales

- **Para todos los dispositivos:** edita `config/channels.json`. Con `"review": true` el canal queda apagado hasta que lo actives.
- **Solo en un dispositivo:** *Parents → Canales*. Necesita una segunda clave, restringida por *sitios web* a tu dominio y a la YouTube Data API v3. No uses la misma del secreto. *Descargar channels.json* sirve para llevar esos cambios al repositorio.

Temas válidos: ver `src/lib/topics.ts`.

## Copia de seguridad

*Parents → Ajustes → Exportar copia* descarga `bestube-copia.json` con todo lo guardado en el dispositivo: gustos, historial, reglas, PIN (como hash), clave de YouTube y canales agregados. *Importar copia* está ahí mismo y en la primera pantalla, que es la que sale cuando se borran los datos. Reemplaza lo que haya; no mezcla.

El archivo es privado: la clave va sin cifrar y el hash de un PIN corto se puede adivinar. `.gitignore` evita subirlo por accidente, pero solo si conserva su nombre.

## Cómo recomienda

Cada video tiene un vector de 384 números que resume de qué trata (`all-MiniLM-L6-v2`). Lo que el niño ve, repite, abandona, marca o busca forma varios centros de interés. El puntaje combina parecido, canal, tema, novedad y éxito dentro del canal. La mezcla final evita 3 videos seguidos del mismo canal y deja un 15 % para descubrir. Los pesos se ajustan en *Parents → Contenido*. El código está en `src/reco/engine.ts`.

No es el filtrado colaborativo de Amazon: ese compara muchos usuarios, y aquí hay uno.

## Lo que no hace

- **No bloquea youtube.com.** Eso se hace con Tiempo en Pantalla (Apple) o Family Link (Android/Chrome). BesTube necesita `youtube-nocookie.com`, `googlevideo.com`, `ytimg.com` y el archivo `www.youtube.com/iframe_api`. **Falta probar** si cada herramienta deja cargar ese archivo cuando bloquea youtube.com; pruébalo en el dispositivo antes de confiar en el bloqueo.
- **El PIN no es seguridad fuerte.** Alguien que sepa abrir las herramientas del navegador se lo salta. Borrar los datos del sitio también borra PIN y límites; se recuperan con una copia.
- **Puede haber anuncios** de YouTube dentro del player.
- *Bloquear salidas a YouTube* aísla el player para que no abra youtube.com. Va más allá de lo que documenta YouTube para el player; se puede apagar en *Parents → Ajustes*.
- Los videos *Made for Kids* se ven, pero no entran al historial ni al algoritmo, porque YouTube lo pide.

## Pruebas

```bash
npm run typecheck
npm test
npm run e2e      # la primera vez: npx playwright install chromium
```
