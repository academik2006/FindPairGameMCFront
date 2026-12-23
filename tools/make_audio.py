#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Генератор звуков для игры «Найди пару» (бренд «Мир суши»).

Скрипт синтезирует аудио с нуля — чужие записи и мелодии не используются,
поэтому проблем с авторскими правами нет:
  * music/valentine_loop.wav — фоновая мелодия ко дню всех влюблённых
    (музыкальная шкатулка + мягкая подложка + бас, вальс 3/4, 8 тактов,
    петля бесшовная: хвост затухания заворачивается в начало);
  * music/card_flip.wav — короткий звук листания/вращения карточки (запасной
    вариант: в config.js по умолчанию стоит сторонний music/card_flip.mp3
    с zvukogram.com, а этот wav — свободная замена без чужих файлов).

Запуск (из корня репозитория):
    python tools/make_audio.py

Зависимости: только стандартная библиотека Python 3 (wave, math, random).
"""

import array
import math
import os
import random
import wave

SR = 22050                      # частота дискретизации, Гц (моно, 16 бит)
HERE = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = os.path.normpath(os.path.join(HERE, '..', 'music'))

# ------------------------------ Ноты ------------------------------

def hz(midi):
    """Частота ноты по MIDI-номеру (69 = ля первой октавы = 440 Гц)."""
    return 440.0 * (2.0 ** ((midi - 69) / 12.0))


# ------------------------- Синтез инструментов -------------------------

def bell_note(midi, dur, amp=1.0):
    """Язычок музыкальной шкатулки: гармоники с экспоненциальным затуханием."""
    freq = hz(midi)
    n = int(dur * SR)
    out = [0.0] * n
    # (множитель частоты, громкость, доля длительности как время затухания)
    partials = ((1.0, 1.00, 0.55), (2.0, 0.30, 0.35), (3.0, 0.12, 0.25), (4.1, 0.05, 0.18))
    for ratio, pamp, pfrac in partials:
        f = freq * ratio
        if f >= SR * 0.45:
            continue
        w = 2.0 * math.pi * f / SR
        tau = dur * pfrac
        for i in range(n):
            out[i] += pamp * math.exp(-(i / SR) / tau) * math.sin(w * i)

    att = max(1, int(0.006 * SR))      # мягкая атака — без щелчка
    rel = max(1, int(0.020 * SR))      # плавное закрытие хвоста
    for i in range(n):
        g = 1.0
        if i < att:
            g = i / att
        left = n - i
        if left < rel:
            g *= left / rel
        out[i] *= amp * g
    return out


def pad_chord(midis, dur, amp):
    """Тихая «подушка»: аккорд синусов с медленной атакой и снятием."""
    n = int(dur * SR)
    out = [0.0] * n
    for m in midis:
        f = hz(m)
        w = 2.0 * math.pi * f / SR
        for i in range(n):
            out[i] += math.sin(w * i) + 0.22 * math.sin(2.0 * w * i)

    att = max(1, int(min(0.30, dur * 0.30) * SR))
    rel = max(1, int(min(0.45, dur * 0.35) * SR))
    for i in range(n):
        g = 1.0
        if i < att:
            g = i / att
        left = n - i
        if left < rel:
            g *= left / rel
        out[i] *= amp * g
    return out


def bass_note(midi, dur, amp):
    """Мягкий бас: основной тон + лёгкая вторая гармоника."""
    f = hz(midi)
    w = 2.0 * math.pi * f / SR
    n = int(dur * SR)
    out = [0.0] * n
    att = max(1, int(0.020 * SR))
    rel = max(1, int(0.060 * SR))
    tau = dur * 0.38
    for i in range(n):
        t = i / SR
        env = math.exp(-t / tau)
        if i < att:
            env *= i / att
        left = n - i
        if left < rel:
            env *= left / rel
        out[i] = amp * env * (math.sin(w * i) + 0.20 * math.sin(2.0 * w * i))
    return out



# ----------------------------- Реверб -----------------------------

def reverb(samples, wet=0.22):
    """Простой реверб (гребенчатые + всепропускающие фильтры), моно."""
    n = len(samples)
    acc = [0.0] * n

    # Гребенчатые фильтры: (задержка в отсчётах, коэффициент обратной связи)
    for delay, g in ((779, 0.805), (809, 0.790), (746, 0.775), (853, 0.760)):
        buf = [0.0] * delay
        p = 0
        for i in range(n):
            y = buf[p]
            buf[p] = samples[i] + y * g
            acc[i] += y
            p += 1
            if p == delay:
                p = 0

    for i in range(n):
        acc[i] *= 0.25

    # Всепропускающие фильтры выравнивают «металлический» призвук
    for delay, g in ((113, 0.5), (278, 0.5)):
        buf = [0.0] * delay
        p = 0
        for i in range(n):
            x = acc[i]
            delayed = buf[p]
            acc[i] = -g * x + delayed
            buf[p] = x + g * delayed
            p += 1
            if p == delay:
                p = 0

    return [samples[i] + wet * acc[i] for i in range(n)]


# ------------------------- Буфер и запись -------------------------

class Loop:
    """Моно-буфер: складывает ноты по времени (в секундах)."""

    def __init__(self, seconds):
        self.n = int(round(seconds * SR))
        self.buf = [0.0] * self.n

    def add(self, start_sec, samples):
        start = int(round(start_sec * SR))
        buf = self.buf
        n = self.n
        for i, v in enumerate(samples):
            idx = start + i
            if idx < n:
                buf[idx] += v


def fold_loop(samples, loop_seconds):
    """Свернуть хвост сигнала за длину петли в её начало (бесшовный стык)."""
    length = int(round(loop_seconds * SR))
    out = [0.0] * length
    for i, v in enumerate(samples):
        out[i % length] += v
    return out


def write_wav(path, samples, peak=0.85):
    """Нормализация по пику и запись 16-битного моно WAV."""
    top = max((abs(v) for v in samples), default=0.0)
    gain = (peak / top) if top > 0.0 else 0.0
    pcm = array.array('h')
    for v in samples:
        s = v * gain
        if s > 1.0:
            s = 1.0
        elif s < -1.0:
            s = -1.0
        pcm.append(int(round(s * 32767)))

    folder = os.path.dirname(path)
    if folder and not os.path.isdir(folder):
        os.makedirs(folder)
    with wave.open(path, 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())
    return len(samples) / float(SR), peak


# ---------------------- Мелодия (14 февраля) ----------------------

BPM = 104.0
BEAT = 60.0 / BPM
BAR = 3.0 * BEAT                 # вальс: три доли в такте

# Аккорды тактов: бас, трезвучие для арпеджио, тихая подложка
CHORDS = {
    'F':  {'bass': 41, 'triad': (65, 69, 72), 'pad': (53, 57, 60)},
    'Dm': {'bass': 38, 'triad': (62, 65, 69), 'pad': (50, 53, 57)},
    'Bb': {'bass': 46, 'triad': (62, 65, 70), 'pad': (46, 50, 53)},
    'C':  {'bass': 48, 'triad': (64, 67, 72), 'pad': (48, 52, 55)},
    'Am': {'bass': 45, 'triad': (64, 69, 72), 'pad': (57, 60, 64)},
}

# 8 тактов: F | Dm | Bb | C | F | Am | Bb | C  (I–vi–IV–V, тёплая «валентинка»)
BARS = ('F', 'Dm', 'Bb', 'C', 'F', 'Am', 'Bb', 'C')

# Мелодия: на такт список (доля от начала такта, MIDI-нота, длительность в долях)
MELODY = (
    ((0.0, 81, 1.0), (1.0, 79, 0.5), (1.5, 77, 0.5), (2.0, 72, 1.0)),  # F:  A G F C
    ((0.0, 74, 1.0), (1.0, 77, 0.5), (1.5, 79, 0.5), (2.0, 81, 1.0)),  # Dm: D F G A
    ((0.0, 82, 1.0), (1.0, 81, 0.5), (1.5, 79, 0.5), (2.0, 77, 1.0)),  # Bb: Bb A G F
    ((0.0, 79, 1.0), (1.0, 76, 2.0)),                                  # C:  G E
    ((0.0, 81, 1.0), (1.0, 84, 0.5), (1.5, 81, 0.5), (2.0, 77, 1.0)),  # F:  A C A F
    ((0.0, 76, 1.0), (1.0, 81, 0.5), (1.5, 79, 0.5), (2.0, 76, 1.0)),  # Am: E A G E
    ((0.0, 77, 1.0), (1.0, 74, 1.0), (2.0, 77, 1.0)),                  # Bb: F D F
    ((0.0, 79, 1.0), (1.0, 76, 0.5), (1.5, 74, 0.5), (2.0, 72, 1.0)),  # C:  G E D C
)


def make_valentine_loop():
    """Фоновая мелодия: бесшовная петля из 8 тактов вальса."""
    loop_seconds = len(BARS) * BAR
    tail_seconds = 2.5           # запас под затухание и реверб
    buf = Loop(loop_seconds + tail_seconds)

    for bar_index, chord_name in enumerate(BARS):
        chord = CHORDS[chord_name]
        bar_start = bar_index * BAR

        # Бас — на первую долю такта
        buf.add(bar_start, bass_note(chord['bass'], 1.6, 0.42))

        # Арпеджио шкатулки: шесть восьмых на такт (вверх-вниз)
        t0, t1, t2 = chord['triad']
        pattern = (t0, t1, t2, t1, t2, t0 + 12)
        for step, midi in enumerate(pattern):
            start = bar_start + step * 0.5 * BEAT
            buf.add(start, bell_note(midi, 1.05, 0.24))

        # Тихая подложка на весь такт
        buf.add(bar_start, pad_chord(chord['pad'], BAR * 1.15, 0.10))

        # Мелодия такта
        for beat_offset, midi, beats in MELODY[bar_index]:
            start = bar_start + beat_offset * BEAT
            buf.add(start, bell_note(midi, beats * BEAT + 0.75, 0.52))

    # Реверб считаем на полном буфере (петля + хвост), и только потом
    # сворачиваем хвост в начало — так и затухание, и реверб переходят
    # через стык петли без обрыва и щелчка.
    samples = fold_loop(reverb(buf.buf, wet=0.22), loop_seconds)
    return samples, loop_seconds


# ------------------ Звук листания / вращения карточки ------------------

def noise_band(n, rnd, env, hp_from, hp_to, lp_from, lp_to, hp_poles=2, lp_poles=3):
    """
    Полоса шума: каскад однополюсных ФВЧ/ФНЧ (крутой спад без резонанса,
    поэтому нет «свиста» и «песка»). Срезы плавно сдвигаются за время звука,
    огибающая env(t) задаёт форму.
    """
    out = [0.0] * n
    hp_prev = [0.0] * hp_poles      # вход фильтра на прошлом отсчёте
    hp_state = [0.0] * hp_poles
    lp_state = [0.0] * lp_poles
    dur = n / float(SR)

    for i in range(n):
        t = i / SR
        p = t / dur

        fc_hp = hp_from + (hp_to - hp_from) * p
        a_hp = 1.0 / (1.0 + 2.0 * math.pi * fc_hp / SR)
        fc_lp = lp_from + (lp_to - lp_from) * p
        a_lp = 1.0 - math.exp(-2.0 * math.pi * fc_lp / SR)

        x = rnd.uniform(-1.0, 1.0)
        for k in range(hp_poles):
            y = a_hp * (hp_state[k] + x - hp_prev[k])
            hp_prev[k] = x
            hp_state[k] = y
            x = y
        for k in range(lp_poles):
            lp_state[k] += a_lp * (x - lp_state[k])
            x = lp_state[k]

        out[i] = x * env(t)

    return out


def scale_peak(samples, target):
    """Масштабировать сигнал так, чтобы его пик стал target."""
    top = max((abs(v) for v in samples), default=0.0)
    if top <= 0.0:
        return samples
    k = target / top
    return [v * k for v in samples]


def make_card_flip():
    """
    Мягкое перелистывание карточки (анимация переворота в CSS — 0.35 с):
      1) низкий «толчок» — карточка отрывается от стола;
      2) бумажный шелест — карточка поворачивается в воздухе;
      3) тихий «щелчок» — карточка легла лицевой стороной.
    Спектр собран так, чтобы основная энергия была в 1–4 кГц (шорох бумаги),
    низ — в 100–500 Гц (плотность карточки), а шипения выше 5 кГц почти нет.
    """
    duration = 0.30
    n = int(duration * SR)

    # --- 1. Бумажный шелест: разгон ~55 мс, затем затухание ---
    def env_swish(t):
        if t < 0.055:
            return (t / 0.055) ** 1.5
        return math.exp(-(t - 0.055) / 0.075)

    swish = noise_band(n, random.Random(20260214), env_swish,
                       hp_from=700.0, hp_to=900.0,
                       lp_from=1500.0, lp_to=3800.0,
                       hp_poles=2, lp_poles=3)

    # --- 2. Тело карточки: короткий низкий толчок на старте ---
    def env_body(t):
        return min(1.0, t / 0.005) * math.exp(-t / 0.035)

    body = noise_band(n, random.Random(7), env_body,
                      hp_from=100.0, hp_to=100.0,
                      lp_from=450.0, lp_to=320.0,
                      hp_poles=1, lp_poles=3)

    # --- 3. Щелчок: карточка «ложится» на 235-й мс ---
    tick_at = 0.235

    def env_tick(t):
        if t < tick_at:
            return 0.0
        dt = t - tick_at
        return min(1.0, dt / 0.002) * math.exp(-dt / 0.011)

    tick = noise_band(n, random.Random(555), env_tick,
                      hp_from=2400.0, hp_to=2000.0,
                      lp_from=5200.0, lp_to=4200.0,
                      hp_poles=2, lp_poles=2)

    swish = scale_peak(swish, 1.00)
    body = scale_peak(body, 0.42)
    tick = scale_peak(tick, 0.32)

    rel = max(1, int(0.030 * SR))     # плавное закрытие в ноль
    out = [0.0] * n
    for i in range(n):
        s = swish[i] + body[i] + tick[i]
        left = n - i
        if left < rel:
            s *= left / float(rel)
        out[i] = s

    return out


# ------------------------------ main ------------------------------

def main():
    loop_samples, loop_seconds = make_valentine_loop()
    loop_path = os.path.join(OUT_DIR, 'valentine_loop.wav')
    dur, peak = write_wav(loop_path, loop_samples, peak=0.85)
    print('music/valentine_loop.wav  всего %.2f c, петля %.2f c, пик %.2f'
          % (dur, loop_seconds, peak))

    flip_path = os.path.join(OUT_DIR, 'card_flip.wav')
    dur, peak = write_wav(flip_path, make_card_flip(), peak=0.50)
    print('music/card_flip.wav       %.2f c, пик %.2f' % (dur, peak))


if __name__ == '__main__':
    main()

