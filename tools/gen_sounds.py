# ModernCraft: офлайн-синтез звуков и музыки (numpy, scipy). Нужен ffmpeg с libvorbis.
# Запуск: python3 tools/gen_sounds.py   -> tools/out/*.wav и *.ogg (потом tools/build.py)
import numpy as np, os, subprocess, json, base64, sys, wave
from scipy import signal

SR = 44100
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')
os.makedirs(OUT, exist_ok=True)
rng = np.random.default_rng(2027)

def tt(n): return np.arange(n) / SR
def mtof(m): return 440.0 * 2 ** ((m - 69) / 12)

def lp(x, fc, order=2):
    return signal.sosfilt(signal.butter(order, min(fc, SR * 0.45), 'low', fs=SR, output='sos'), x)
def hp(x, fc, order=2):
    return signal.sosfilt(signal.butter(order, fc, 'high', fs=SR, output='sos'), x)
def bp(x, lo, hi, order=2):
    return signal.sosfilt(signal.butter(order, [lo, min(hi, SR * 0.45)], 'band', fs=SR, output='sos'), x)

def fades(x, a=0.002, r=0.006):
    x = x.copy(); na, nr = int(a * SR), int(r * SR)
    if na: x[:na] *= np.linspace(0, 1, na)
    if nr: x[-nr:] *= np.linspace(1, 0, nr)
    return x

def reverb(x, rt60=1.6, mix=0.22, damp=4200, pre=0.012, tail=None):
    n = int(rt60 * 1.1 * SR)
    ir = rng.standard_normal(n) * np.exp(-6.91 * tt(n) / rt60)
    ir = lp(ir, damp)
    for d, g in [(0.011, .5), (0.019, .4), (0.027, .32), (0.036, .25)]:      # ранние отражения
        k = int(d * SR)
        if k < n: ir[k] += g * 2
    ir = np.concatenate([np.zeros(int(pre * SR)), ir]); ir /= np.sqrt(np.sum(ir ** 2))
    wet = signal.fftconvolve(x, ir)
    out = np.zeros(len(wet)); out[:len(x)] += x; out += mix * wet * 1.4
    return out

def put(buf, sig, t0):
    i = int(round(t0 * SR))
    if i < 0: sig = sig[-i:]; i = 0
    if i + len(sig) > len(buf): sig = sig[:max(0, len(buf) - i)]
    buf[i:i + len(sig)] += sig

# ---------- инструменты ----------
def epiano(f, dur, vel=0.5):
    """мягкое электропиано (FM): тёплое тело + короткий «язычок» в атаке"""
    n = int((dur + 0.7) * SR); t = tt(n)
    tau = 1.1 * (262 / f) ** 0.3
    idx = (0.9 + 1.4 * vel) * np.exp(-t / 0.22) + 0.12
    car = np.sin(2 * np.pi * f * t + idx * np.sin(2 * np.pi * f * t))
    tine = 0.18 * vel * np.sin(2 * np.pi * f * 7 * t) * np.exp(-t / 0.035)
    y = (car + tine) * np.exp(-t / tau) * np.minimum(1, t / 0.004)
    rel = np.ones(n); i0 = int(dur * SR); rel[i0:] = np.exp(-tt(n - i0) / 0.16)
    return tailfade(lp(y * rel * vel, 5200))

def musicbox(f, dur, vel=0.5):
    """шкатулка/челеста: чуть неточные гармоники, быстрое затухание верхних"""
    n = int((dur + 1.8) * SR); t = tt(n)
    ratios = [1, 2.0, 3.01, 4.07, 5.43]; amps = [1, .42, .2, .1, .05]; taus = [1.25, .6, .32, .18, .1]
    k = (523 / f) ** 0.25
    y = sum(a * np.sin(2 * np.pi * f * r * t) * np.exp(-t / (tau * k)) for r, a, tau in zip(ratios, amps, taus))
    y *= np.minimum(1, t / 0.0015)
    tick = lp(rng.standard_normal(n), 3500) * np.exp(-t / 0.004) * 0.05
    rel = np.ones(n); i0 = int(dur * SR); rel[i0:] = np.exp(-tt(n - i0) / 0.35)
    return tailfade((y + tick) * rel * vel, 300)

def bell(f, vel=0.5, ring=0.55):
    n = int((ring * 2.6 + 0.3) * SR); t = tt(n)
    ratios = [1, 2.76, 5.4, 8.93]; amps = [1, .5, .28, .12]; taus = [ring * .9, ring * .5, ring * .3, ring * .18]
    y = sum(a * np.sin(2 * np.pi * f * r * t) * np.exp(-t / tau) for r, a, tau in zip(ratios, amps, taus))
    return tailfade(y * np.minimum(1, t / 0.0012) * vel, 200)

def pad(f, dur, vel=0.3):
    n = int((dur + 1.6) * SR); t = tt(n); y = np.zeros(n)
    for det in (-7, 0, 6):                       # три слегка расстроенных «пилы» (аддитивно, без алиасинга)
        ff = f * 2 ** (det / 1200)
        for k in range(1, 14):
            if ff * k < 4000: y += np.sin(2 * np.pi * ff * k * t + k) / k
    a, r = 0.55, 0.9
    e = np.minimum(1, t / a); i0 = int(dur * SR); e[i0:] *= np.exp(-tt(n - i0) / (r / 3))
    return tailfade(lp(y, 1500) * e * vel * 0.33, 400)

def bass(f, dur, vel=0.5):
    n = int((dur + 0.6) * SR); t = tt(n)
    y = np.sin(2 * np.pi * f * t) + 0.35 * np.sin(2 * np.pi * 2 * f * t) + 0.12 * np.sin(2 * np.pi * 3 * f * t)
    e = np.exp(-t / 1.4) * np.minimum(1, t / 0.012); i0 = int(dur * SR); e[i0:] *= np.exp(-tt(n - i0) / 0.1)
    return tailfade(y * e * vel, 150)

def shaker(vel=0.4):
    n = int(0.09 * SR); t = tt(n)
    y = hp(rng.standard_normal(n), 5500) * np.exp(-t / 0.016)
    for fr in (3100, 4300, 6100):
        y += 0.15 * np.sin(2 * np.pi * fr * t) * np.exp(-t / 0.05)
    return y * np.minimum(1, t / 0.003) * vel * np.concatenate([np.ones(n - 300), np.linspace(1, 0, 300)])

def tailfade(y, ms=140):
    k = min(len(y), int(ms / 1000 * SR)); y = y.copy(); y[-k:] *= 0.5 * (1 + np.cos(np.linspace(0, np.pi, k))); return y

def human(t, jit=0.006): return t + rng.normal(0, jit)

# ---------- музыка ----------
def render_loop(build, length, tail=3.5):
    """build(buf) заполняет буфер; хвост реверберации/нот заворачивается в начало — шов не слышен"""
    L = int(length * SR); buf = np.zeros(L + int(tail * SR))
    build(buf); return buf, L

def wrap_tail(buf, L):
    out = buf[:L].copy(); tail = buf[L:]; out[:min(len(tail), L)] += tail[:L]; return out

def music_calm():
    bpm = 72; eighth = 60 / bpm / 2; bar = eighth * 8; BARS = 16
    chords = [
        dict(bass=48, tones=[60, 64, 67, 71], pad=[48, 55, 64]),   # Cmaj7
        dict(bass=45, tones=[57, 60, 64, 67], pad=[45, 52, 60]),   # Am7
        dict(bass=41, tones=[53, 57, 60, 64], pad=[41, 48, 57]),   # Fmaj7
        dict(bass=43, tones=[55, 59, 62, 64], pad=[43, 50, 59]),   # G6
    ]
    arps = [[0, 1, 2, 3, 2, 1, 2, 1], [0, 2, 1, 3, 1, 2, 3, 2]]
    mel = {  # (шаг, нота midi, длина в шагах)
        0: [(0, 76, 3), (3, 79, 1), (4, 76, 2), (6, 74, 2)], 1: [(0, 72, 3), (3, 76, 1), (4, 74, 4)],
        2: [(0, 69, 2), (2, 72, 2), (4, 76, 3), (7, 74, 1)], 3: [(0, 74, 4), (4, 71, 4)],
        4: [(0, 79, 3), (3, 76, 1), (4, 79, 2), (6, 81, 2)], 5: [(0, 79, 2), (2, 76, 2), (4, 72, 4)],
        6: [(0, 81, 3), (3, 79, 1), (4, 76, 2), (6, 72, 2)], 7: [(0, 74, 6)],
    }
    def build(buf):
        for b in range(BARS):
            c = chords[b % 4]; t0 = b * bar; sec = b // 4
            put(buf, bass(mtof(c['bass']), bar * 0.96, 0.55), t0)
            for p in c['pad']: put(buf, pad(mtof(p), bar * 1.02, 0.30 if sec != 3 else 0.36), t0)
            arp = arps[(b // 2) % 2]
            for s in range(8):
                m = c['tones'][arp[s]] + (12 if sec == 2 and s % 4 == 3 else 0)
                v = (0.30 + 0.07 * (s % 4 == 0)) * rng.uniform(0.9, 1.1) * (0.8 if sec == 3 else 1)
                put(buf, epiano(mtof(m), eighth * 1.6, v), human(t0 + s * eighth, 0.005))
            if 4 <= b < 12:
                for (s, m, d) in mel[b - 4]:
                    put(buf, musicbox(mtof(m), d * eighth * 0.9, 0.34 * rng.uniform(0.92, 1.05)), human(t0 + s * eighth, 0.004))
            if b == 15: put(buf, musicbox(mtof(88), 1.2, 0.12), t0 + 6 * eighth)    # лёгкий «блик» перед повтором
    buf, L = render_loop(build, bar * BARS)
    buf = reverb(buf, rt60=2.1, mix=0.26, damp=3800)
    return wrap_tail(buf, L)

def music_winter():
    bpm = 104; q = 60 / bpm; e = q / 2; bar = q * 3; BARS = 32
    prog = ['G', 'Em', 'C', 'D', 'G', 'C', 'D', 'G'] * 2
    ch = {'G': dict(bass=43, tones=[55, 59, 62], high=[67, 71, 74]), 'Em': dict(bass=40, tones=[52, 55, 59], high=[64, 67, 71]),
          'C': dict(bass=48, tones=[55, 60, 64], high=[67, 72, 76]), 'D': dict(bass=50, tones=[57, 62, 66], high=[69, 74, 78])}
    A = {0: [(0, 71, 2), (2, 74, 2), (4, 79, 2)], 1: [(0, 76, 3), (3, 74, 1), (4, 71, 2)], 2: [(0, 72, 2), (2, 76, 2), (4, 79, 2)], 3: [(0, 78, 3), (3, 76, 1), (4, 74, 2)],
         4: [(0, 71, 2), (2, 74, 2), (4, 79, 2)], 5: [(0, 79, 3), (3, 76, 1), (4, 72, 2)], 6: [(0, 69, 2), (2, 74, 2), (4, 78, 2)], 7: [(0, 79, 6)]}
    B = {0: [(0, 74, 1), (1, 79, 1), (2, 83, 2), (4, 81, 2)], 1: [(0, 79, 3), (3, 76, 1), (4, 79, 2)], 2: [(0, 76, 2), (2, 79, 2), (4, 84, 2)], 3: [(0, 83, 3), (3, 81, 1), (4, 78, 2)],
         4: [(0, 79, 2), (2, 83, 2), (4, 86, 2)], 5: [(0, 84, 3), (3, 79, 1), (4, 76, 2)], 6: [(0, 78, 2), (2, 81, 2), (4, 86, 2)], 7: [(0, 79, 6)]}
    def build(buf):
        for b in range(BARS):
            name = prog[b % 16]; c = ch[name]; t0 = b * bar; second = b >= 16
            put(buf, bass(mtof(c['bass']), q * 0.95, 0.52), t0)
            for p in c['tones']: put(buf, pad(mtof(p), bar * 1.02, 0.26), t0)
            for beat in (1, 2):
                for k, m in enumerate(c['high']):
                    put(buf, epiano(mtof(m), q * 0.8, 0.17 * rng.uniform(.9, 1.1)), human(t0 + beat * q + k * 0.012, 0.004))
            for beat in range(3):
                put(buf, shaker(0.30 if beat == 0 else 0.20) * (1.25 if second else 1), human(t0 + beat * q, 0.004))
            phr = (A if (b % 16) < 8 else B)[b % 8]
            for (s, m, d) in phr:
                put(buf, musicbox(mtof(m), d * e * 0.9, 0.36 * rng.uniform(.92, 1.05)), human(t0 + s * e, 0.004))
                if second: put(buf, bell(mtof(m + 12), 0.05, 0.5), human(t0 + s * e, 0.004))
    buf, L = render_loop(build, bar * BARS)
    buf = reverb(buf, rt60=2.4, mix=0.3, damp=4500)
    return wrap_tail(buf, L)

# ---------- эффекты ----------
def tone_soft(f, dur, tau, harm=(1, .25, .08)):
    n = int(dur * SR); t = tt(n)
    return sum(a * np.sin(2 * np.pi * f * (i + 1) * t) for i, a in enumerate(harm)) * np.exp(-t / tau) * np.minimum(1, t / 0.002)

def sfx_ui():
    n = int(0.09 * SR); t = tt(n); f = 760 * np.exp(-t / 0.05) + 420
    y = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.022)
    y += 0.25 * lp(rng.standard_normal(n), 3000) * np.exp(-t / 0.004)
    return fades(y)
def sfx_select():
    return fades(tone_soft(587, 0.14, 0.04, (1, .5, .18, .06)) * 1.0)
def sfx_mode():
    y = np.zeros(int(0.3 * SR)); put(y, tone_soft(392, 0.2, 0.06, (1, .45, .15)), 0); put(y, tone_soft(587, 0.22, 0.07, (1, .45, .15)), 0.075)
    return fades(y)
def sfx_jump():
    n = int(0.2 * SR); t = tt(n); f = 250 + 380 * (1 - np.exp(-t / 0.07))
    y = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.07) * 0.8
    y += 0.5 * bp(rng.standard_normal(n), 500, 2200) * np.exp(-t / 0.05)
    return fades(lp(y, 3500))
def sfx_land():
    n = int(0.22 * SR); t = tt(n); f = 55 + 80 * np.exp(-t / 0.035)
    y = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.07)
    y += 0.55 * lp(rng.standard_normal(n), 700) * np.exp(-t / 0.03)
    return fades(y)
def sfx_step(v):
    n = int(0.09 * SR); t = tt(n); fc = [(380, 1500), (300, 1200), (450, 1800)][v]
    y = bp(rng.standard_normal(n), *fc) * np.exp(-t / 0.022) * np.minimum(1, t / 0.003)
    y += 0.5 * np.sin(2 * np.pi * (70 + 15 * v) * t) * np.exp(-t / 0.03)
    return fades(y)
def sfx_break():
    n = int(0.34 * SR); y = np.zeros(n); t = tt(n)
    y += 0.9 * hp(rng.standard_normal(n), 1800) * np.exp(-t / 0.018) * np.minimum(1, t / 0.0015)
    for _ in range(9):                                               # осыпающиеся крошки
        g = int(rng.uniform(0.012, 0.03) * SR); at = rng.uniform(0.012, 0.2)
        grain = bp(rng.standard_normal(g), rng.uniform(700, 1800), rng.uniform(2200, 5200)) * np.hanning(g) * rng.uniform(.25, .6)
        put(y, grain, at)
    y += 0.8 * np.sin(2 * np.pi * (60 + 90 * np.exp(-t / 0.03)) * t) * np.exp(-t / 0.07)
    y += 0.4 * lp(rng.standard_normal(n), 900) * np.exp(-t / 0.05)
    return fades(y)
def sfx_place():
    n = int(0.16 * SR); t = tt(n); f = 150 + 110 * np.exp(-t / 0.03)
    y = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.05)
    y += 0.35 * np.sin(2 * np.pi * 480 * t) * np.exp(-t / 0.02)
    y += 0.5 * bp(rng.standard_normal(n), 900, 2600) * np.exp(-t / 0.006)
    return fades(y)
def sfx_coin():
    y = np.zeros(int(2.2 * SR)); put(y, bell(mtof(83), 0.6, 0.18), 0); put(y, bell(mtof(88), 0.75, 0.55), 0.075)
    return fades(reverb(y, 0.5, 0.12, 6000), 0.001, 0.05)
def sfx_gift():
    y = np.zeros(int(3.2 * SR))
    for i, m in enumerate((84, 88, 91, 96)): put(y, bell(mtof(m), 0.55, 0.4 + 0.1 * i), i * 0.085)
    sp = hp(rng.standard_normal(int(0.6 * SR)), 6500) * np.exp(-tt(int(0.6 * SR)) / 0.18) * 0.12; put(y, sp, 0.05)
    return fades(reverb(y, 0.9, 0.18, 6500), 0.001, 0.08)
def sfx_reward():
    y = np.zeros(int(4.2 * SR))
    for i, m in enumerate((72, 76, 79, 84)): put(y, epiano(mtof(m), 0.5, 0.45), i * 0.11)
    for i, m in enumerate((84, 88, 91, 96)): put(y, bell(mtof(m), 0.35, 0.6), 0.35 + i * 0.07)
    put(y, pad(mtof(60), 1.3, 0.5), 0.0); put(y, pad(mtof(67), 1.3, 0.5), 0.0)
    return fades(reverb(y, 1.4, 0.22, 5000), 0.002, 0.15)
def sfx_newyear():
    L = int(7.2 * SR); y = np.zeros(L)
    for k, (t0, f1) in enumerate(((0.0, 1900), (0.55, 2300), (1.1, 2000))):          # запуск и взрыв салюта
        n = int(0.45 * SR); t = tt(n); f = 500 + (f1 - 500) * (t / 0.45) ** 1.4
        w = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.minimum(1, t / 0.02) * np.linspace(1, 0.2, n) * 0.16; put(y, w, t0)
        bt = t0 + 0.45; nb = int(1.1 * SR); tb = tt(nb)
        boom = lp(rng.standard_normal(nb), 1400) * np.exp(-tb / 0.12) * 0.9
        boom += np.sin(2 * np.pi * (70 + 60 * np.exp(-tb / 0.05)) * tb) * np.exp(-tb / 0.1) * 0.9
        put(y, boom, bt)
        for _ in range(26):                                                              # треск искр
            g = int(0.004 * SR); put(y, hp(rng.standard_normal(g), 3000) * np.hanning(g) * rng.uniform(.15, .5), bt + rng.uniform(0.05, 0.9))
    for i, m in enumerate((79, 83, 86, 91, 95, 98)): put(y, bell(mtof(m), 0.4, 0.9), 1.9 + i * 0.13)
    for m in (67, 71, 74, 79): put(y, pad(mtof(m - 12), 2.2, 0.6), 1.9)
    return fades(reverb(y, 2.0, 0.28, 5500), 0.002, 0.3)

def lufs_like(x): return 20 * np.log10(np.sqrt(np.mean(x ** 2)) + 1e-12)

def finalize(x, peak=0.9, rms_db=None, hard=True, trim=True):
    x = x - np.mean(x)
    if trim:
        idx = np.where(np.abs(x) > 2e-4 * np.max(np.abs(x)))[0]
        if len(idx): x = x[:idx[-1] + 1]
        k = min(len(x), int(0.04 * SR)); x = x.copy(); x[-k:] *= 0.5 * (1 + np.cos(np.linspace(0, np.pi, k)))
    if rms_db is not None:
        x = x * 10 ** (rms_db / 20) / (np.sqrt(np.mean(x ** 2)) + 1e-12)
        x = np.tanh(x * 0.85) / 0.85                  # мягкое ограничение пиков
    m = np.max(np.abs(x)) + 1e-12
    return x / m * peak

def write_wav(path, x):
    with wave.open(path, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes((np.clip(x, -1, 1) * 32767).astype('<i2').tobytes())

def to_ogg(wav, ogg, q):
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', wav, '-c:a', 'libvorbis', '-q:a', str(q), '-ac', '1', ogg], check=True)

if __name__ == '__main__':
    jobs = {
        'ui': (sfx_ui, .62, None), 'select': (sfx_select, .5, None), 'mode': (sfx_mode, .62, None), 'jump': (sfx_jump, .62, None),
        'land': (sfx_land, .75, None), 'step0': (lambda: sfx_step(0), .42, None), 'step1': (lambda: sfx_step(1), .42, None), 'step2': (lambda: sfx_step(2), .42, None),
        'break': (sfx_break, .92, None), 'place': (sfx_place, .85, None), 'coin': (sfx_coin, .88, None), 'gift': (sfx_gift, .88, None),
        'reward': (sfx_reward, .9, None), 'newyear': (sfx_newyear, .92, None),
    }
    only = sys.argv[1:]
    report = {}
    for name, (fn, peak, _) in jobs.items():
        if only and name not in only: continue
        x = finalize(fn(), peak); wav = os.path.join(OUT, name + '.wav'); write_wav(wav, x); to_ogg(wav, os.path.join(OUT, name + '.ogg'), 4)
        report[name] = (len(x) / SR, lufs_like(x))
    for name, fn in (('music_calm', music_calm), ('music_winter', music_winter)):
        if only and name not in only: continue
        x = finalize(fn(), 0.9, rms_db=-19.0, trim=False); wav = os.path.join(OUT, name + '.wav'); write_wav(wav, x); to_ogg(wav, os.path.join(OUT, name + '.ogg'), 3)
        report[name] = (len(x) / SR, lufs_like(x))
    for k, v in report.items(): print('%-13s %6.2fs  RMS %6.1f dBFS' % (k, v[0], v[1]))
