---
name: 'songsee'
description: '由PSPDFKit创始人开发的音频可视化工具，通过songsee CLI生成专业级频谱图与多面板特征分析，助力音频研究与内容创作。'
homepage: https://github.com/steipete/songsee
metadata:
  {
    'clawdbot':
      {
        'emoji': '🌊',
        'requires': { 'bins': ['songsee'] },
        'install':
          [
            {
              'id': 'brew',
              'kind': 'brew',
              'formula': 'steipete/tap/songsee',
              'bins': ['songsee'],
              'label': 'Install songsee (brew)',
            },
          ],
      },
  }
category: '图表'
---

# songsee

Generate spectrograms + feature panels from audio.

Quick start

- Spectrogram: `songsee track.mp3`
- Multi-panel: `songsee track.mp3 --viz spectrogram,mel,chroma,hpss,selfsim,loudness,tempogram,mfcc,flux`
- Time slice: `songsee track.mp3 --start 12.5 --duration 8 -o slice.jpg`
- Stdin: `cat track.mp3 | songsee - --format png -o out.png`

Common flags

- `--viz` list (repeatable or comma-separated)
- `--style` palette (classic, magma, inferno, viridis, gray)
- `--width` / `--height` output size
- `--window` / `--hop` FFT settings
- `--min-freq` / `--max-freq` frequency range
- `--start` / `--duration` time slice
- `--format` jpg|png

Notes

- WAV/MP3 decode native; other formats use ffmpeg if available.
- Multiple `--viz` renders a grid.
