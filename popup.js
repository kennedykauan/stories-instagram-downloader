const statusEl = document.getElementById("status");
const mediaListEl = document.getElementById("media-list");
const refreshBtn = document.getElementById("refresh-btn");

/**
 * Injected into the active Instagram tab to locate visible story media.
 * On /stories/, prioritizes the centered active story and skips side carousel previews.
 */
function collectVisibleStoryMedia() {
  const MIN_SIZE = 180;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const onStoriesRoute = window.location.pathname.includes("/stories/");

  const isVisibleInViewport = (el) => {
    const rect = el.getBoundingClientRect();
    if (rect.width < MIN_SIZE || rect.height < MIN_SIZE) return false;
    if (rect.bottom <= 0 || rect.top >= vh || rect.right <= 0 || rect.left >= vw) {
      return false;
    }
    const style = window.getComputedStyle(el);
    return style.display !== "none" && style.visibility !== "hidden" && Number(style.opacity) > 0;
  };

  const pickBestSrcFromSrcset = (srcset) => {
    if (!srcset) return "";
    let bestUrl = "";
    let bestWidth = -1;
    for (const part of srcset.split(",")) {
      const tokens = part.trim().split(/\s+/);
      if (tokens.length === 0 || !tokens[0]) continue;
      const url = tokens[0];
      const descriptor = tokens[1] || "";
      const width = descriptor.endsWith("w") ? parseInt(descriptor, 10) || 0 : 0;
      if (width >= bestWidth) {
        bestWidth = width;
        bestUrl = url;
      }
    }
    return bestUrl;
  };

  const computeCenterDistance = (rect) => {
    const centerX = rect.left + rect.width / 2;
    return Math.abs(centerX - vw / 2);
  };

  const results = [];
  const seen = new Set();

  for (const video of document.querySelectorAll("video")) {
    if (!isVisibleInViewport(video)) continue;
    const sourceEl = video.querySelector("source[src]");
    const url = video.currentSrc || video.src || (sourceEl ? sourceEl.src : "");
    if (!url || seen.has(url)) continue;
    seen.add(url);

    const rect = video.getBoundingClientRect();
    results.push({
      kind: "video",
      url,
      poster: video.poster || "",
      width: video.videoWidth || Math.round(rect.width),
      height: video.videoHeight || Math.round(rect.height),
      duration: Number.isFinite(video.duration) ? video.duration : 0,
      area: rect.width * rect.height,
      renderedHeight: rect.height,
      centerDist: computeCenterDistance(rect),
      isBlobStream: url.startsWith("blob:")
    });
  }

  for (const img of document.querySelectorAll("img")) {
    if (!isVisibleInViewport(img)) continue;
    const url = pickBestSrcFromSrcset(img.srcset) || img.currentSrc || img.src;
    if (!url || seen.has(url)) continue;
    seen.add(url);

    const rect = img.getBoundingClientRect();
    results.push({
      kind: "image",
      url,
      poster: url,
      width: img.naturalWidth || Math.round(rect.width),
      height: img.naturalHeight || Math.round(rect.height),
      duration: 0,
      area: rect.width * rect.height,
      renderedHeight: rect.height,
      centerDist: computeCenterDistance(rect),
      isBlobStream: url.startsWith("blob:")
    });
  }

  const hasCenteredVideo =
    onStoriesRoute &&
    results.some(
      (item) =>
        item.kind === "video" &&
        item.centerDist <= vw * 0.22 &&
        item.renderedHeight >= vh * 0.45
    );

  const enriched = results
    .map((item) => ({
      ...item,
      isCenterStory:
        onStoriesRoute &&
        item.centerDist <= vw * 0.22 &&
        item.renderedHeight >= vh * 0.45
    }))
    // Avoid showing the video's hidden poster <img> when the active center story is a <video>,
    // while preserving all side-carousel story images.
    .filter((item) => !(hasCenteredVideo && item.isCenterStory && item.kind === "image"));

  enriched.sort(
    (a, b) =>
      Number(b.isCenterStory) - Number(a.isCenterStory) ||
      a.centerDist - b.centerDist ||
      b.area - a.area
  );

  return {
    pathname: window.location.pathname,
    items: enriched
  };
}

/**
 * Injected into the active Instagram tab to capture an MSE/blob <video>
 * via HTMLMediaElement.captureStream() + MediaRecorder while displaying a
 * floating progress bar in the corner of the page.
 */
function startStoryVideoCapture() {
  if (window.__storySaverRecording) {
    return { started: false, reason: "Já existe uma gravação em andamento nesta aba." };
  }

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const videos = Array.from(document.querySelectorAll("video")).filter((v) => {
    const rect = v.getBoundingClientRect();
    if (rect.width < 180 || rect.height < 180) return false;
    if (rect.bottom <= 0 || rect.top >= vh || rect.right <= 0 || rect.left >= vw) return false;
    const style = window.getComputedStyle(v);
    return style.display !== "none" && style.visibility !== "hidden" && Number(style.opacity) > 0;
  });

  if (videos.length === 0) {
    return { started: false, reason: "Nenhum vídeo visível encontrado na página." };
  }

  videos.sort((a, b) => {
    const ra = a.getBoundingClientRect();
    const rb = b.getBoundingClientRect();
    const da = Math.abs(ra.left + ra.width / 2 - vw / 2);
    const db = Math.abs(rb.left + rb.width / 2 - vw / 2);
    return da - db || rb.width * rb.height - ra.width * ra.height;
  });

  const video = videos[0];
  const getStream = video.captureStream || video.mozCaptureStream;
  if (typeof getStream !== "function" || typeof MediaRecorder === "undefined") {
    return { started: false, reason: "Este navegador não suporta captureStream/MediaRecorder." };
  }

  const mimeCandidates = [
    { mime: 'video/mp4; codecs="avc1.42E01E, mp4a.40.2"', ext: "mp4" },
    { mime: "video/mp4", ext: "mp4" },
    { mime: 'video/webm; codecs="vp9, opus"', ext: "webm" },
    { mime: 'video/webm; codecs="vp8, opus"', ext: "webm" },
    { mime: "video/webm", ext: "webm" }
  ];
  const chosen =
    mimeCandidates.find((c) => MediaRecorder.isTypeSupported(c.mime)) ||
    { mime: "video/webm", ext: "webm" };

  window.__storySaverRecording = true;

  const originalSrc = video.currentSrc || video.src;
  const wasMuted = video.muted;
  let cancelled = false;
  let stopped = false;
  let maxTimeSeen = 0;

  // Floating HUD so the recording keeps running cleanly after the popup closes.
  const hud = document.createElement("div");
  Object.assign(hud.style, {
    position: "fixed",
    right: "18px",
    bottom: "18px",
    zIndex: "2147483647",
    background: "rgba(17, 19, 24, 0.94)",
    color: "#f3f4f6",
    border: "1px solid #2b313d",
    borderRadius: "10px",
    padding: "12px 14px",
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    fontSize: "13px",
    boxShadow: "0 10px 28px rgba(0,0,0,0.45)",
    display: "flex",
    flexDirection: "column",
    gap: "8px",
    minWidth: "240px"
  });

  const label = document.createElement("div");
  label.style.fontWeight = "600";
  label.textContent = "Gravando vídeo do story...";

  const sub = document.createElement("div");
  Object.assign(sub.style, { fontSize: "12px", color: "#9ca3af" });
  sub.textContent = "Preparando stream...";

  const btnRow = document.createElement("div");
  Object.assign(btnRow.style, { display: "flex", gap: "8px" });

  const stopBtn = document.createElement("button");
  stopBtn.type = "button";
  stopBtn.textContent = "Parar e salvar";
  Object.assign(stopBtn.style, {
    flex: "1",
    border: "none",
    borderRadius: "6px",
    padding: "7px 10px",
    background: "#e1306c",
    color: "#fff",
    fontWeight: "600",
    fontSize: "12px",
    cursor: "pointer"
  });

  const cancelBtn = document.createElement("button");
  cancelBtn.type = "button";
  cancelBtn.textContent = "Cancelar";
  Object.assign(cancelBtn.style, {
    border: "1px solid #374151",
    borderRadius: "6px",
    padding: "7px 10px",
    background: "#1f2430",
    color: "#d1d5db",
    fontWeight: "600",
    fontSize: "12px",
    cursor: "pointer"
  });

  btnRow.append(stopBtn, cancelBtn);
  hud.append(label, sub, btnRow);
  document.body.appendChild(hud);

  const chunks = [];
  let recorder;
  let timerId;
  let safetyTimeoutId;
  let srcObserver;

  const cleanup = () => {
    clearInterval(timerId);
    clearTimeout(safetyTimeoutId);
    video.removeEventListener("ended", finishRecording);
    video.removeEventListener("timeupdate", onTimeUpdate);
    video.removeEventListener("emptied", finishRecording);
    if (srcObserver) srcObserver.disconnect();
    video.muted = wasMuted;
    window.__storySaverRecording = false;
    setTimeout(() => hud.remove(), 1200);
  };

  const finishRecording = () => {
    if (stopped) return;
    stopped = true;
    stopBtn.disabled = true;
    cancelBtn.disabled = true;
    sub.textContent = cancelled ? "Cancelado." : "Finalizando arquivo...";
    if (recorder && recorder.state !== "inactive") {
      try {
        recorder.stop();
      } catch {
        cleanup();
      }
    } else {
      cleanup();
    }
  };

  const onTimeUpdate = () => {
    const cur = video.currentTime || 0;
    const dur = Number.isFinite(video.duration) ? video.duration : 0;
    if (cur > maxTimeSeen) maxTimeSeen = cur;

    // Detect loop restart or near-end before Instagram advances to the next story.
    if (maxTimeSeen > 1.0 && cur < 0.35) {
      finishRecording();
      return;
    }
    if (dur > 0.6 && cur >= dur - 0.14) {
      finishRecording();
      return;
    }
    if ((video.currentSrc || video.src) !== originalSrc) {
      finishRecording();
    }
  };

  stopBtn.addEventListener("click", () => finishRecording());
  cancelBtn.addEventListener("click", () => {
    cancelled = true;
    finishRecording();
  });

  (async () => {
    try {
      // Unmute briefly during capture so audio tracks are recorded if present.
      if (wasMuted) video.muted = false;
      try {
        video.currentTime = 0;
      } catch {
        // Ignore seek errors on live buffers.
      }
      await video.play().catch(() => {});

      const stream = getStream.call(video);
      recorder = new MediaRecorder(stream, {
        mimeType: chosen.mime,
        videoBitsPerSecond: 5_000_000
      });

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };

      recorder.onstop = () => {
        if (!cancelled && chunks.length > 0) {
          const blob = new Blob(chunks, { type: chosen.mime });
          const blobUrl = URL.createObjectURL(blob);
          const now = new Date();
          const pad = (n) => String(n).padStart(2, "0");
          const stamp =
            `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-` +
            `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;

          const a = document.createElement("a");
          a.href = blobUrl;
          a.download = `instagram-story-${stamp}.${chosen.ext}`;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
          label.textContent = "Download iniciado!";
          sub.textContent = `Arquivo .${chosen.ext} salvo pelo navegador.`;
        } else if (!cancelled) {
          label.textContent = "Nenhum dado gravado";
          sub.textContent = "Tente manter o vídeo tocando durante a gravação.";
        }
        cleanup();
      };

      video.addEventListener("ended", finishRecording, { once: true });
      video.addEventListener("timeupdate", onTimeUpdate);
      video.addEventListener("emptied", finishRecording, { once: true });

      srcObserver = new MutationObserver(() => {
        if ((video.currentSrc || video.src) !== originalSrc) {
          finishRecording();
        }
      });
      srcObserver.observe(video, { attributes: true, attributeFilter: ["src"] });

      recorder.start(250);

      const startedAt = Date.now();
      const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
      timerId = setInterval(() => {
        const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);
        sub.textContent = dur > 0
          ? `Tempo: ${elapsed}s / ${dur.toFixed(1)}s (${chosen.ext.toUpperCase()})`
          : `Tempo: ${elapsed}s (${chosen.ext.toUpperCase()})`;
      }, 200);

      const maxWaitMs = dur > 0 ? (dur + 1.0) * 1000 : 60000;
      safetyTimeoutId = setTimeout(finishRecording, maxWaitMs);
    } catch (err) {
      label.textContent = "Erro ao gravar";
      sub.textContent = err?.message || String(err);
      cleanup();
    }
  })();

  return { started: true, ext: chosen.ext };
}

function buildFilename(kind, url) {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const stamp =
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-` +
    `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;

  let ext = kind === "video" ? "mp4" : "jpg";
  try {
    const pathname = new URL(url).pathname.toLowerCase();
    if (pathname.endsWith(".png")) ext = "png";
    else if (pathname.endsWith(".webp")) ext = "webp";
    else if (pathname.endsWith(".mp4")) ext = "mp4";
  } catch {
    // Fallback to default extension above.
  }

  return `instagram-story-${stamp}.${ext}`;
}

function setStatus(message) {
  statusEl.textContent = message;
}

function renderItems(items, tabId, onStoriesRoute) {
  mediaListEl.replaceChildren();

  for (const item of items) {
    const card = document.createElement("article");
    card.className = "media-card";

    const meta = document.createElement("div");
    meta.className = "media-meta";

    const typeSpan = document.createElement("span");
    typeSpan.className = "media-type";
    const durLabel = item.duration > 0 ? ` (${item.duration.toFixed(1)}s)` : "";
    const roleLabel = onStoriesRoute
      ? item.isCenterStory
        ? " · Story ativo"
        : " · Carrossel"
      : "";
    typeSpan.textContent =
      (item.kind === "video" ? `Vídeo${durLabel}` : "Foto") + roleLabel;

    const sizeSpan = document.createElement("span");
    sizeSpan.textContent = `${item.width} × ${item.height}`;

    meta.append(typeSpan, sizeSpan);
    card.appendChild(meta);

    if (item.poster && item.poster.startsWith("https://")) {
      const preview = document.createElement("img");
      preview.className = "media-preview";
      preview.src = item.poster;
      preview.alt = item.kind === "video" ? "Prévia do vídeo" : "Prévia da foto";
      card.appendChild(preview);
    }

    if (item.isBlobStream && item.kind === "video") {
      const info = document.createElement("p");
      info.className = "note-info";
      info.textContent =
        "Stream MSE (blob:): clique abaixo para capturar o vídeo + áudio direto do player em tempo real.";
      card.appendChild(info);

      const captureBtn = document.createElement("button");
      captureBtn.className = "btn btn-primary";
      captureBtn.type = "button";
      captureBtn.textContent = "Gravar e baixar vídeo";
      captureBtn.addEventListener("click", async () => {
        captureBtn.disabled = true;
        captureBtn.textContent = "Iniciando captura...";
        try {
          const [{ result }] = await chrome.scripting.executeScript({
            target: { tabId },
            func: startStoryVideoCapture
          });
          if (result?.started) {
            // Close popup so focus returns to Instagram and playback runs smoothly.
            window.close();
          } else {
            setStatus(result?.reason || "Não foi possível iniciar a gravação.");
            captureBtn.disabled = false;
            captureBtn.textContent = "Gravar e baixar vídeo";
          }
        } catch (err) {
          setStatus(`Erro ao iniciar captura: ${err?.message || err}`);
          captureBtn.disabled = false;
          captureBtn.textContent = "Gravar e baixar vídeo";
        }
      });
      card.appendChild(captureBtn);
    } else if (item.url.startsWith("https://")) {
      const downloadBtn = document.createElement("button");
      downloadBtn.className = "btn btn-primary";
      downloadBtn.type = "button";
      downloadBtn.textContent = item.kind === "video" ? "Baixar vídeo" : "Baixar foto";
      downloadBtn.addEventListener("click", async () => {
        downloadBtn.disabled = true;
        downloadBtn.textContent = "Iniciando download...";
        try {
          await chrome.downloads.download({
            url: item.url,
            filename: buildFilename(item.kind, item.url),
            saveAs: true
          });
          downloadBtn.textContent = "Download iniciado";
        } catch (err) {
          downloadBtn.textContent = "Erro ao baixar";
          setStatus(`Falha no download: ${err?.message || err}`);
        } finally {
          setTimeout(() => {
            downloadBtn.disabled = false;
            downloadBtn.textContent = item.kind === "video" ? "Baixar vídeo" : "Baixar foto";
          }, 1500);
        }
      });
      card.appendChild(downloadBtn);
    } else {
      const warn = document.createElement("p");
      warn.className = "note-warn";
      warn.textContent = "Formato de URL não suportado para download direto.";
      card.appendChild(warn);
    }

    mediaListEl.appendChild(card);
  }
}

async function scanActiveTab() {
  mediaListEl.replaceChildren();
  setStatus("Analisando aba ativa...");

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !tab.url) {
      setStatus("Nenhuma aba ativa encontrada.");
      return;
    }

    let parsedUrl;
    try {
      parsedUrl = new URL(tab.url);
    } catch {
      setStatus("Abra um story no Instagram (https://www.instagram.com) para testar.");
      return;
    }

    if (!parsedUrl.hostname.endsWith("instagram.com")) {
      setStatus("Abra uma aba do Instagram (instagram.com/stories/...) para detectar a mídia.");
      return;
    }

    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: collectVisibleStoryMedia
    });

    const items = result?.items || [];
    if (items.length === 0) {
      setStatus("Nenhuma mídia de story visível encontrada na tela atual. Abra um story e clique em Atualizar.");
      return;
    }

    const onStoriesRoute = result?.pathname?.includes("/stories/");
    setStatus(
      onStoriesRoute
        ? `${items.length} mídia(s) detectada(s) no story ativo.`
        : `${items.length} mídia(s) visível(is) encontrada(s) na página.`
    );
    renderItems(items, tab.id, Boolean(onStoriesRoute));
  } catch (err) {
    setStatus(`Não foi possível inspecionar esta aba: ${err?.message || err}`);
  }
}

refreshBtn.addEventListener("click", scanActiveTab);
document.addEventListener("DOMContentLoaded", scanActiveTab);
