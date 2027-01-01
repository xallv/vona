// One foreground widget and one silent, prepared widget. Never move a mounted
// iframe between parents: WebView2 would navigate it and lose its state.
const slots = new Set();
const options = { auto_play: false, show_comments: false, show_user: true };

function discard(slot) {
  if (!slots.delete(slot)) return;
  clearTimeout(slot.expiry);
  slot.owner = null;
  for (const event of slot.bound) slot.widget.unbind(event);
  slot.frame.remove();
}

function create(recording, autoplay) {
  const frame = document.createElement("iframe");
  frame.allow = "autoplay; encrypted-media";
  frame.tabIndex = -1;
  frame.src =
    "https://w.soundcloud.com/player/?" +
    new URLSearchParams({
      url: recording.url,
      ...options,
      auto_play: autoplay,
      color: "#698646",
    });
  document.getElementById("soundcloud").append(frame);
  const widget = SC.Widget(frame);
  const slot = {
    frame,
    widget,
    bound: [],
    ready: false,
    owner: null,
    generation: 0,
  };
  slots.add(slot);
  const bind = (key, fn) => {
    const event = SC.Widget.Events[key];
    if (!event) return;
    slot.bound.push(event);
    widget.bind(event, fn);
  };
  bind("PLAY", () => {
    if (!slot.owner || !slot.ready) widget.pause();
    else slot.owner.play();
  });
  bind("PAUSE", () => slot.ready && slot.owner?.pause());
  bind("PLAY_PROGRESS", (p) => {
    if (slot.ready && slot.started)
      slot.owner?.progress(p.currentPosition / 1000);
  });
  bind("LOAD_PROGRESS", (p) => slot.owner?.buffer(p.loadProgress));
  bind("FINISH", () => slot.ready && slot.started && slot.owner?.finish());
  bind("ERROR", () => {
    if (slot.owner) slot.owner.failed();
    else discard(slot);
  });
  return slot;
}

function prepare(recording, autoplay = false) {
  const idle = [...slots].filter((s) => !s.owner);
  const prepared = idle.find((s) => !s.used && s.url === recording.url);
  if (prepared) return prepared;
  let slot = idle.find((s) => s.ready);
  if (!slot && slots.size >= 2) discard(idle[0]);
  const reuse = !!slot;
  slot ??= create(recording, autoplay);
  const generation = ++slot.generation;
  const { widget } = slot;
  clearTimeout(slot.expiry);
  Object.assign(slot, {
    url: recording.url,
    ready: false,
    used: false,
    started: false,
  });
  slot.frame.title = recording.title;
  const loaded = () => {
    if (!slots.has(slot) || slot.generation !== generation || slot.ready)
      return;
    slot.ready = true;
    if (slot.owner) slot.owner.ready();
    else widget.setVolume(0);
  };
  try {
    if (reuse)
      widget.load(recording.url, {
        ...options,
        auto_play: autoplay,
        callback: loaded,
      });
    else {
      slot.bound.push(SC.Widget.Events.READY);
      widget.bind(SC.Widget.Events.READY, loaded);
    }
  } catch (error) {
    discard(slot);
    throw error;
  }
  return slot;
}

export function warmSoundCloud(recording) {
  const slot = prepare(recording);
  clearTimeout(slot.expiry);
  slot.expiry = setTimeout(() => {
    if (!slot.owner && !slot.ready) discard(slot);
  }, 18000);
}

export function openSoundCloud(recording, callbacks) {
  const slot = prepare(recording, true);
  clearTimeout(slot.expiry);
  const w = slot.widget;
  slot.used = true;
  const owner = {
    ...callbacks,
    ready() {
      if (slot.owner !== owner) return;
      w.getDuration((ms) => {
        if (slot.owner === owner) callbacks.duration(ms / 1000);
      });
      w.getCurrentSound?.((sound) => {
        if (slot.owner === owner && sound?.policy === "SNIP")
          callbacks.preview();
      });
      if (slot.owner === owner) {
        callbacks.ready();
        // A READY widget can still ignore the first play command.
        setTimeout(() => {
          if (slot.owner !== owner || slot.started) return;
          w.isPaused?.((paused) => {
            if (slot.owner !== owner || slot.started) return;
            callbacks.waiting(paused);
            if (paused) w.play();
          });
        }, 2400);
      }
    },
    play() {
      slot.started = true;
      callbacks.play();
    },
  };
  slot.owner = owner;
  if (slot.ready) queueMicrotask(owner.ready);
  return {
    stop(broken) {
      if (slot.owner !== owner) return;
      slot.owner = null;
      if (broken || !slot.ready) discard(slot);
      else {
        w.setVolume(0);
        w.pause();
      }
    },
    play: () => w.play(),
    pause: () => w.pause(),
    seek: (t) => w.seekTo(t * 1000),
    volume: (v) => w.setVolume(v),
  };
}
