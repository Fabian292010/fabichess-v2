# Mapa de features — FabiChess v2

Journeys de verificación, desde el punto de vista del usuario. Cada
archivo responde: qué es la feature, cómo se llega a ella, cómo se
maneja con Playwright + tauri-driver y qué estado observable prueba
que funciona. Un feature sin journey en este mapa no se da por
verificado.

| Feature | Archivo | Ruta |
|---|---|---|
| Jugar contra Stockfish | [play-vs-engine.md](play-vs-engine.md) | `/` → «Jugar contra Stockfish» |
| Analizar un PGN | [analyze-pgn.md](analyze-pgn.md) | `/analisis` |
| Resolver un puzzle | [puzzle.md](puzzle.md) | `/puzzles` |
| Completar un día del plan | [plan-day.md](plan-day.md) | `/plan` |

Features fuera de este mapa (Fase 2+): importar de Chess.com/Lichess,
explorador por Elo, laboratorio, Maia 3. Cuando lleguen, se añade un
archivo por feature aquí antes de darlas por verificadas.

Harness: Playwright + tauri-driver contra el binario real (ver
`../SKILL.md`, secciones Launch / Doctor / Drive). La vista previa web
(`vite preview`, puerto 4173) es solo superficie de reserva y su
evidencia se rotula «web + mock».
