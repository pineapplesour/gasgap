"""Record the GasGap demo video by driving the real app, with narration timed to each scene.

usage: python video/record.py BASE_URL OUT_DIR
  1. edge-tts narrates each scene of video/scenes.json
  2. Playwright drives the app; CDP screencast frames are kept with wall-clock timestamps
  3. ffmpeg builds a constant 30 fps video and lays the narration under it -> OUT_DIR/demo.mp4 (+ demo.srt)
Captions are drawn on the page (bottom bar), so the video and the .srt say the same thing.
"""
import sys, os, json, time, subprocess, re, base64
from playwright.sync_api import sync_playwright

BASE, OUT = sys.argv[1].rstrip("/") + "/", os.path.abspath(sys.argv[2])
HERE = os.path.dirname(os.path.abspath(__file__))
os.makedirs(OUT, exist_ok=True)
W, H = 1280, 800
EDGE = os.path.expanduser("~/miniconda3/bin/edge-tts")
VOICE = "en-US-AndrewNeural"
CHROME = os.path.expanduser("~/.cache/ms-playwright/chromium-1200/chrome-linux64/chrome")
scenes = json.load(open(os.path.join(HERE, "scenes.json")))
for s in scenes:
    mp3 = os.path.join(OUT, f"tts_{s['id']}.mp3")
    if not os.path.exists(mp3):
        subprocess.run([EDGE, "--voice", VOICE, "--rate=+6%", "--text", s["say"], "--write-media", mp3], check=True, capture_output=True)
    s["dur"] = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", mp3], capture_output=True, text=True).stdout.strip())
    print(s["id"], round(s["dur"], 1), flush=True)

OVERLAY = """
(() => { if (document.getElementById('demo-cap')) return;
  const st = document.createElement('style');
  st.textContent = `#demo-cap{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);max-width:1040px;width:max-content;background:rgba(25,31,40,.88);color:#fff;font:600 21px/1.4 -apple-system,Segoe UI,sans-serif;padding:12px 22px;border-radius:14px;z-index:2147483646;text-align:center;pointer-events:none}
  #demo-cap:empty{display:none} #demo-cur{position:fixed;left:640px;top:400px;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:50%;background:rgba(49,130,246,.35);border:2px solid #3182f6;z-index:2147483647;pointer-events:none;transition:left .55s ease,top .55s ease}`;
  document.documentElement.appendChild(st);
  const c = document.createElement('div'); c.id = 'demo-cap'; document.documentElement.appendChild(c);
  const k = document.createElement('div'); k.id = 'demo-cur'; document.documentElement.appendChild(k);
})()"""
srt, PUMP = [], [None]
t0 = None


def now(): return time.time() - t0
def nap(sec=0.05):
    PUMP[0].wait_for_timeout(int(sec * 1000)) if PUMP[0] else time.sleep(sec)


def cap(pg, text):
    pg.evaluate(OVERLAY); pg.evaluate("t => { document.getElementById('demo-cap').textContent = t }", text)


def chunks(text):
    parts = re.split(r"(?<=[.!?:])\s+", text); out, cur = [], ""
    for p in parts:
        if len(cur) + len(p) > 110 and cur: out.append(cur); cur = p
        else: cur = (cur + " " + p).strip()
    return out + ([cur] if cur else [])


def scene(pg, sid, actions):
    s = next(x for x in scenes if x["id"] == sid); start = now(); s["start"] = start
    parts = chunks(s["say"]); total = sum(len(p) for p in parts); marks, acc = [], 0
    for p in parts: marks.append((start + s["dur"] * acc / total, p)); acc += len(p)
    st = {"i": 0}
    def tick():
        while st["i"] < len(marks) and now() >= marks[st["i"]][0]:
            cap(pg, marks[st["i"]][1]); st["i"] += 1
    tick(); actions(tick)
    while now() < start + s["dur"] + 0.6: tick(); nap()
    for k, (t, p) in enumerate(marks):
        srt.append((t, marks[k + 1][0] if k + 1 < len(marks) else start + s["dur"] + 0.3, p))


def wait(sec, tick):
    t = time.time()
    while time.time() - t < sec: tick(); nap(0.05)


def move(pg, sel, tick, dx=None, dy=None):
    box = pg.locator(sel).first.bounding_box()
    x = box["x"] + (box["width"] / 2 if dx is None else dx); y = box["y"] + (box["height"] / 2 if dy is None else dy)
    pg.evaluate(OVERLAY)
    pg.evaluate("([x,y]) => { const c = document.getElementById('demo-cur'); c.style.left = x + 'px'; c.style.top = y + 'px'; }", [x, y])
    wait(0.65, tick); return x, y


def click(pg, sel, tick, pause=0.5, dx=None, dy=None):
    x, y = move(pg, sel, tick, dx, dy)
    if dx is None: pg.locator(sel).first.click()
    else:  # re-measure after the cursor animation: a smooth scroll may still have been moving the page
        box = pg.locator(sel).first.bounding_box(); pg.mouse.click(box["x"] + dx, box["y"] + (box["height"] / 2 if dy is None else dy))
    wait(pause, tick)


def scroll_to(pg, y, tick, sec=0.8):
    pg.evaluate("y => window.scrollTo({top: y, behavior: 'smooth'})", y); wait(sec, tick)


CARD = """<html><body style="margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:#fff;font-family:-apple-system,Segoe UI,sans-serif;color:#191f28">
<div style="max-width:1080px;padding:40px">%s</div></body></html>"""
TITLE = CARD % """<div style="font-size:26px;font-weight:700;color:#03b26c;margin-bottom:24px">GasGap</div>
<div style="font-size:58px;font-weight:800;line-height:1.15;letter-spacing:-.03em">Anaesthetic gases warm the planet.<br><span style="color:#03b26c">Find them. Close the gap.</span></div>
<div style="font-size:22px;color:#6b7684;margin-top:26px">From the purchase records a hospital already has. Runs in your browser.</div>"""
WHY = CARD % """<div style="font-size:24px;color:#6b7684;margin-bottom:8px">One hospital, 18 days of weighing nitrous oxide cylinders (Gaff et al. 2024)</div>
<div style="font-size:48px;font-weight:800;letter-spacing:-.02em;margin-bottom:30px"><span style="color:#f04452">83.5%</span> leaked before reaching a patient<br><span style="font-size:30px;color:#4e5968">about 101 t CO&#8322;e a year, like driving 400,000 km</span></div>
<div style="font-size:26px;font-weight:700;margin-bottom:14px">And almost all anaesthetic vapour ends up in the air</div>
<table style="font-size:25px;border-collapse:collapse;width:100%;background:#f2f4f6;border-radius:18px">
<tr style="color:#6b7684;font-size:19px"><td style="padding:14px 24px">1 hour, 2 L/min, 1 MAC</td><td>kg CO&#8322;e</td><td>like driving</td></tr>
<tr style="border-top:1px solid #e5e8eb"><td style="padding:14px 24px">Desflurane</td><td style="font-weight:800;color:#f04452">153</td><td>617 km</td></tr>
<tr style="border-top:1px solid #e5e8eb"><td style="padding:14px 24px">Sevoflurane</td><td style="font-weight:800;color:#03b26c">3.6</td><td>14 km</td></tr></table>
<div style="font-size:21px;color:#4e5968;margin-top:26px;line-height:1.5">And nitrous oxide leaks: in 18 London hospitals only about <b>18%</b> of what was bought was used on patients (NoMoreGas, BJA 2024).</div>"""
LIMIT = CARD % """<div style="font-size:40px;font-weight:800;letter-spacing:-.02em;margin-bottom:22px">What it can't do</div>
<div style="font-size:24px;line-height:1.55">Not clinical advice. Purchases are not exactly use. The N&#8322;O gap is an estimate.<br>Not yet tried with a real hospital's data: the sample is made up.</div>
<div style="font-size:20px;line-height:1.6;color:#4e5968;margin-top:30px;background:#f2f4f6;border-radius:18px;padding:20px 24px">
<b>Built during Green Shift Hacks:</b> all code, tests and text, solo.<br>
<b>Data:</b> published sources only (IPCC AR6, FDA labels, BJA and AIC studies, US EPA).<br>
<b>AI help:</b> Claude assisted with code and text. Narration is synthetic.</div>"""
CLOSE = CARD % """<div style="font-size:26px;font-weight:700;color:#03b26c;margin-bottom:24px">GasGap</div>
<div style="font-size:54px;font-weight:800;line-height:1.2;letter-spacing:-.03em">Find the gas.<br>Close the gap.</div>
<div style="font-size:23px;color:#6b7684;margin-top:26px">gasgap.pages.dev · github.com/pineapplesour/gasgap<br>Hyeongbin Park, Biomedical Engineering, Yonsei University</div>"""

def slide(pg, sel, val, tick, steps=12):
    """drag a range input to val visibly"""
    cur = float(pg.eval_on_selector(sel, "e => e.value"))
    move(pg, sel, tick)
    for k in range(1, steps + 1):
        v = cur + (val - cur) * k / steps
        pg.eval_on_selector(sel, "(e, v) => { e.value = v; e.dispatchEvent(new Event('input', {bubbles: true})); }", v); wait(0.07, tick)

def top_of(pg, sel): return pg.evaluate("s => document.querySelector(s).getBoundingClientRect().top + window.scrollY", sel)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME)
    ctx = b.new_context(viewport={"width": W, "height": H}, bypass_csp=True)  # only so the recorder can draw captions; the app itself is unchanged
    pg = ctx.new_page(); PUMP[0] = pg
    pg.goto(BASE); pg.wait_for_load_state("networkidle"); pg.evaluate("localStorage.clear()")
    fdir = os.path.join(OUT, "frames"); os.makedirs(fdir, exist_ok=True)
    for f in os.listdir(fdir): os.remove(os.path.join(fdir, f))
    frames = []; cdp = ctx.new_cdp_session(pg)
    def on_frame(ev):
        fn = os.path.join(fdir, f"{len(frames):05d}.jpg")
        open(fn, "wb").write(base64.b64decode(ev["data"])); frames.append((ev["metadata"]["timestamp"], fn))
        try: cdp.send("Page.screencastFrameAck", {"sessionId": ev["sessionId"]})
        except Exception: pass
    cdp.on("Page.screencastFrame", on_frame)
    pg.set_content(TITLE)
    cdp.send("Page.startScreencast", {"format": "jpeg", "quality": 92, "maxWidth": W, "maxHeight": H, "everyNthFrame": 1})
    t0 = time.time()
    scene(pg, "title", lambda tick: None)
    scene(pg, "why", lambda tick: pg.set_content(WHY))

    def sample(tick):
        pg.goto(BASE + "?demo=1#footprint"); pg.wait_for_load_state("networkidle"); wait(1.0, tick)
        click(pg, "#btn-sample", tick, pause=0.8)
    scene(pg, "sample", sample)

    def footprint(tick):
        move(pg, "#fp-total", tick); wait(2.0, tick); move(pg, "#fp-bars .bar-row", tick); wait(2.5, tick); move(pg, "#fp-note", tick)
    scene(pg, "footprint", footprint)

    def paste(tick):
        click(pg, "#mode-paste", tick, pause=0.6); click(pg, "#btn-parse", tick, pause=0.8)
        scroll_to(pg, top_of(pg, "#parse-out") - 200, tick, 1.0); move(pg, ".parse-tbl tr.skip", tick)
    scene(pg, "paste", paste)

    def gap(tick):
        scroll_to(pg, 0, tick, 0.3); click(pg, ".tabs a[data-tab=gap]", tick, pause=1.0)
        move(pg, "#g-cases", tick); wait(1.2, tick); move(pg, ".tank", tick); wait(1.5, tick); move(pg, "#gap-t", tick)
    scene(pg, "gap", gap)

    def published(tick):
        scroll_to(pg, top_of(pg, "#g-used") - 250, tick, 0.8); move(pg, "#g-used", tick); wait(1.0, tick)
        click(pg, "#btn-published", tick, pause=1.0); scroll_to(pg, 0, tick, 0.6); move(pg, "#gap-t", tick)
    scene(pg, "published", published)

    def plan(tick):
        pg.evaluate("() => { document.getElementById('btn-sample').click(); }")
        click(pg, ".tabs a[data-tab=plan]", tick, pause=1.0); move(pg, "#plan-saved", tick)
    scene(pg, "plan", plan)

    def rank(tick):
        move(pg, "#plan-steps li:nth-child(1)", tick); wait(2.2, tick); move(pg, "#plan-steps li:nth-child(2) .d", tick); wait(2.5, tick); move(pg, "#plan-steps li:nth-child(3) .d", tick)
    scene(pg, "rank", rank)

    def sliders(tick):
        slide(pg, "#l-des", 50, tick); wait(1.2, tick); move(pg, "#plan-saved", tick); wait(1.0, tick)
        slide(pg, "#l-des", 90, tick); click(pg, "details summary", tick, pause=1.0)
    scene(pg, "sliders", sliders)

    def report(tick):
        pg.emulate_media(media="print"); wait(3.0, tick); pg.emulate_media(media="screen")
    scene(pg, "report", report)

    def case(tick):
        click(pg, ".tabs a[data-tab=case]", tick, pause=0.8); move(pg, "#c-kg", tick); wait(0.8, tick)
        slide(pg, "#c-fgf", 6, tick); wait(0.6, tick); slide(pg, "#c-fgf", 2, tick)
        click(pg, "#c-agent button[data-agent=sevoflurane]", tick, pause=1.2)
    scene(pg, "case", case)

    def method(tick):
        click(pg, ".tabs a[data-tab=method]", tick, pause=0.8); scroll_to(pg, top_of(pg, ".prose table:nth-of-type(2)") - 150, tick, 1.2); wait(3.0, tick)
        scroll_to(pg, top_of(pg, ".src") - 150, tick, 1.2)
    scene(pg, "method", method)
    scene(pg, "limits", lambda tick: pg.set_content(LIMIT))
    scene(pg, "close", lambda tick: pg.set_content(CLOSE))
    wait(1.0, lambda: None)
    t_end = time.time()
    cdp.send("Page.stopScreencast"); ctx.close(); b.close()

keep = sorted(frames)
seq = os.path.join(OUT, "seq"); os.makedirs(seq, exist_ok=True)
for f in os.listdir(seq): os.remove(os.path.join(seq, f))
j, nout = 0, int((t_end - t0) * 30)
for k in range(nout):
    t = t0 + k / 30
    while j + 1 < len(keep) and keep[j + 1][0] <= t: j += 1
    os.symlink(keep[j][1], os.path.join(seq, f"{k:06d}.jpg"))
vid = os.path.join(OUT, "screen.mp4")
subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", "30", "-i", os.path.join(seq, "%06d.jpg"), "-vf", f"scale={W}:{H}",
                "-c:v", "libx264", "-preset", "veryfast", "-crf", "16", "-pix_fmt", "yuv420p", vid], check=True)


def ts(t):
    t = max(t, 0); h = int(t // 3600); m = int(t % 3600 // 60); s = t % 60
    return f"{h:02d}:{m:02d}:{s:06.3f}".replace(".", ",")


with open(os.path.join(OUT, "demo.srt"), "w") as f:
    for i, (a, bb, txt) in enumerate(srt, 1): f.write(f"{i}\n{ts(a)} --> {ts(bb)}\n{txt}\n\n")
inputs, fl = ["-i", vid], []
for k, s in enumerate(scenes):
    inputs += ["-i", os.path.join(OUT, f"tts_{s['id']}.mp3")]; fl.append(f"[{k + 1}:a]adelay={int(s['start'] * 1000)}:all=1[a{k}]")
mix = "".join(f"[a{k}]" for k in range(len(scenes))) + f"amix=inputs={len(scenes)}:normalize=0,loudnorm=I=-16:TP=-1.5[a]"
subprocess.run(["ffmpeg", "-y", "-loglevel", "error", *inputs, "-filter_complex", ";".join(fl) + ";" + mix, "-map", "0:v", "-map", "[a]",
                "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p", "-r", "30", "-c:a", "aac", "-b:a", "160k",
                os.path.join(OUT, "demo.mp4")], check=True)
json.dump([{k: s[k] for k in ("id", "say", "start", "dur")} for s in scenes], open(os.path.join(OUT, "timeline.json"), "w"), indent=1)
print("done", os.path.join(OUT, "demo.mp4"), round(t_end - t0, 1), "s")
