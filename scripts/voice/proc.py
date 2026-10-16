import soundfile as sf, numpy as np
s, sr = sf.read("13b.wav")
# stutter: repeat the first 0.18s twice, then a mid-word glitch near the end
rng = np.random.default_rng(13)
a = s[:int(sr*0.2)]
out = [a[:int(sr*0.09)], np.zeros(int(sr*0.03)), a[:int(sr*0.09)], np.zeros(int(sr*0.04)), s]
y = np.concatenate(out)
# insert a repeated grain before the last word
n = len(y); cut = int(n*0.74)
grain = y[cut:cut+int(sr*0.07)]
y = np.concatenate([y[:cut], grain, grain, grain[::-1]*0.6, y[cut:]])
# layer an octave-down ghost (simple resample)
ghost = np.interp(np.arange(0, len(y), 0.5), np.arange(len(y)), y)[:len(y)] * 0.0
idx = np.arange(int(len(y)*1.0))
low = np.interp(idx*0.75, np.arange(len(y)), y)
y2 = np.zeros(len(y)+int(sr*0.6)); y2[:len(y)] += y; y2[int(sr*0.03):int(sr*0.03)+len(low)] += low*0.45
sf.write("13b_fx.wav", y2/np.max(np.abs(y2))*0.9, sr)
