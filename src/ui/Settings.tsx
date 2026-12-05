// Ajustes (Task 12): sección de motor y sección de instalación.
//
// Todo lo que se muestra aquí es información honesta sobre esta fase:
// - Motor: Stockfish 17 real en escritorio; profundidad de análisis 10
//   y de juego hasta 11 (la profundidad 13 del diseño es demasiado
//   lenta por posición en una máquina débil; ver AnalysisPanel y
//   GameView). Maia 3 llega en la Fase 2: todavía no hay selector.
// - Instalación: qué se instala en cada plataforma y sus límites
//   reales, en el orden de prioridad decidido por Fabián (Ruling P20):
//   Windows primero, luego Android e iOS, Linux al final. En Android
//   el motor no está disponible en esta fase (Ruling P19): los sidecars
//   de Tauri son solo de escritorio, así que la .apk se empaqueta sin
//   Stockfish y las funciones que lo necesitan fallan de forma cerrada. En iOS la vía elegida por
//   Fabián es el sideloading gratuito (7 días), no la cuenta Apple
//   Developer de $99/año: la .ipa no se construye en CI.
// - Llaves: en esta fase no hay nada que configurar (Lichess y
//   YouTube llegan en la Fase 2); las llaves nunca van en el código.
// - Usuario guardado: Chesslayer15 (Chess.com) / gamerpro344
//   (Lichess), solo lectura por ahora.
import type { JSX } from 'react'
import './Settings.css'
import './shared.css'

export default function Settings(): JSX.Element {
  return (
    <section className="panel-plan ajustes" aria-label="Ajustes">
      <h2 className="titulo-seccion">Ajustes</h2>

      <h3 className="panel-subtitulo">Motor</h3>
      <dl className="panel-datos">
        <div>
          <dt>Motor</dt>
          <dd>Stockfish 17</dd>
        </div>
        <div>
          <dt>Profundidad de análisis</dt>
          <dd>10</dd>
        </div>
        <div>
          <dt>Profundidad de juego</dt>
          <dd>Hasta 11, según el nivel (1–5)</dd>
        </div>
        <div>
          <dt>Estado del motor</dt>
          <dd>
            Disponible en Windows y Linux. En Android, el motor no está
            disponible en Android en esta fase: la .apk se instala sin
            Stockfish y jugar contra el motor o analizar no funciona ahí
            todavía. El tablero, los puzzles y el plan sí funcionan.
          </dd>
        </div>
        <div>
          <dt>Maia 3 (sparring humano)</dt>
          <dd>
            Todavía no disponible: llega en la Fase 2. Cuando no cargue,
            la app usará un modo humano simulado y lo dirá así.
          </dd>
        </div>
      </dl>

      <h3 className="panel-subtitulo">Instalación</h3>
      <dl className="panel-datos">
        <div>
          <dt>Windows</dt>
          <dd>
            Instalador .exe (NSIS). Sin certificado de firma: Windows
            SmartScreen puede avisar al instalar; es normal en esta fase.
          </dd>
        </div>
        <div>
          <dt>Android</dt>
          <dd>
            Archivo .apk para instalar directo en el teléfono (no hace
            falta cuenta de Google Play). El motor no está disponible en
            Android en esta fase.
          </dd>
        </div>
        <div>
          <dt>iOS (iPad)</dt>
          <dd>
            Por sideloading con certificado gratuito de Apple ID (7 días):
            1) instala AltStore (o similar) en el iPad; 2) consigue el
            archivo .ipa; 3) instálalo con AltStore usando tu Apple ID;
            4) vuelve a firmarlo cada 7 días, o dejará de abrir. La .ipa
            no se construye automáticamente: hace falta un Mac con Xcode
            y tus certificados.
          </dd>
        </div>
        <div>
          <dt>Linux</dt>
          <dd>AppImage o paquete .deb, sin firma.</dd>
        </div>
      </dl>

      <h3 className="panel-subtitulo">Tu usuario</h3>
      <dl className="panel-datos">
        <div>
          <dt>Chess.com</dt>
          <dd>Chesslayer15</dd>
        </div>
        <div>
          <dt>Lichess</dt>
          <dd>gamerpro344</dd>
        </div>
      </dl>
      <p>
        Cambiar el usuario guardado todavía no está disponible en esta
        fase.
      </p>

      <h3 className="panel-subtitulo">Llaves</h3>
      <p>
        Todavía no hay nada que configurar aquí: las llaves de Lichess y
        de YouTube llegan en la Fase 2 y se guardarán en Ajustes, nunca
        en el código.
      </p>
    </section>
  )
}
