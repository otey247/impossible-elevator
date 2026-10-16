import soundfile as sf, numpy as np, json, os
from kokoro_onnx import Kokoro
k = Kokoro("kokoro-v1.0.onnx", "voices-v1.0.bin")
V = "af_heart"
lines = {
 "welcome": "Welcome aboard the Halcyon lift. Please select a floor.",
 "L": "Lobby.",
 "2": "Floor two. The Old Growth.",
 "7": "Floor seven. The Deep. Please hold your breath.",
 "9": "Floor nine. The Mirror Flats.",
 "12": "Floor twelve. Low Orbit. Gravity is not included.",
 "21": "Floor twenty-one. The Infinite Library. Quiet, please.",
 "44": "Floor forty-four. The Polar Night.",
 "-3": "Floor minus three. You have been here before.",
 "13a": "Floor thirteen.",
 "13b": "This floor does not exist.",
 "13c": "Please remain calm. The building is larger on the inside.",
 "13d": "Every floor is the ground floor of another.",
 "13e": "Returning you to the lobby. Thank you for riding with Halcyon.",
 "phone": "Halcyon Lift Company. All of our operators are on another floor. Please hold.",
}
out = "/home/claude/elevator/voice_raw"; os.makedirs(out, exist_ok=True)
for key, text in lines.items():
    s, sr = k.create(text, voice=V, speed=0.92, lang="en-us")
    s = np.concatenate([np.zeros(int(sr*0.05)), s, np.zeros(int(sr*0.25))])
    sf.write(f"{out}/{key}.wav", s, sr)
    print(key, round(len(s)/sr,2))
json.dump(lines, open(f"{out}/lines.json","w"), indent=1)
