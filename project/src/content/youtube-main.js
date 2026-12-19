// Runs in the page's MAIN world on YouTube. It exposes ONLY what the isolated content script cannot reach:
// the player's own API (caption track list, active track, track switching).
// Requests/responses travel as JSON strings through CustomEvents on window.
(function () {
  if (window.__fgnYtMain) return;
  window.__fgnYtMain = true;
  const player = () => document.getElementById('movie_player') || document.querySelector('.html5-video-player');
  const respond = (id, data) => window.dispatchEvent(new CustomEvent('fgn-yt-res', { detail: JSON.stringify({ id, ...data }) }));

  function tracks() {
    const p = player();
    let resp = null;
    try { resp = p && p.getPlayerResponse && p.getPlayerResponse(); } catch {}
    if (!resp) resp = window.ytInitialPlayerResponse || null;
    const list = (resp && resp.captions && resp.captions.playerCaptionsTracklistRenderer && resp.captions.playerCaptionsTracklistRenderer.captionTracks) || [];
    let active = null;
    try { active = p && p.getOption && p.getOption('captions', 'track'); } catch {}
    return {
      videoId: (resp && resp.videoDetails && resp.videoDetails.videoId) || new URL(location.href).searchParams.get('v') || '',
      tracks: list.map((t) => ({
        lang: t.languageCode, kind: t.kind || '', baseUrl: t.baseUrl,
        name: (t.name && (t.name.simpleText || (t.name.runs && t.name.runs.map((r) => r.text).join('')))) || '',
      })),
      active: active && active.languageCode ? { lang: active.languageCode, kind: active.kind || '' } : null,
    };
  }

  window.addEventListener('fgn-yt-req', (e) => {
    let req; try { req = JSON.parse(e.detail); } catch { return; }
    try {
      if (req.op === 'tracks') respond(req.id, { ok: true, ...tracks() });
      else if (req.op === 'setTrack') {
        const p = player();
        const t = { languageCode: req.lang }; if (req.kind) t.kind = req.kind;
        p.setOption('captions', 'track', t);
        respond(req.id, { ok: true });
      } else respond(req.id, { ok: false, error: 'unknown op' });
    } catch (err) { respond(req.id, { ok: false, error: String(err) }); }
  });
})();
