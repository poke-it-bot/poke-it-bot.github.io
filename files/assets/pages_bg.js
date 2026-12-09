/* Blurred push-clip background for the object pages. Same bands as index.html. */
(function () {
  var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var wrap = document.createElement("div");
  wrap.id = "studio-bg-scroll";
  wrap.setAttribute("aria-hidden", "true");
  document.body.insertBefore(wrap, document.body.firstChild);
  var base = "../assets/bg_clips/";
  var N_BANDS = 6;
  var io = ("IntersectionObserver" in window && !reduce) ? new IntersectionObserver(function (es) {
    es.forEach(function (e) {
      var v = e.target;
      if (e.isIntersecting) { var p = v.play(); if (p && p.catch) p.catch(function () {}); }
      else { v.pause(); }
    });
  }, { rootMargin: "260px 0px" }) : null;
  function fill() {
    var w = Math.max(window.innerWidth || 1280, 320);
    var stepH = Math.max(200, Math.round(w * 9 / 16 * 0.80));
    var docH = Math.max(document.body.scrollHeight, document.documentElement.scrollHeight, window.innerHeight * 2);
    var need = Math.ceil(docH / stepH) + 1;
    while (wrap.children.length < need) {
      var idx = wrap.children.length;
      var bi = idx % N_BANDS;
      var band = document.createElement("div");
      band.className = "bg-band";
      var v = document.createElement("video");
      v.muted = true; v.loop = true; v.playsInline = true;
      v.poster = base + "band_" + bi + ".jpg";
      v.preload = idx === 0 ? "auto" : "none";
      v.src = base + "band_" + bi + ".mp4";
      band.appendChild(v);
      wrap.appendChild(band);
      if (io) io.observe(v);
      else if (!reduce && idx === 0) { var p = v.play(); if (p && p.catch) p.catch(function () {}); }
    }
  }
  fill();
  window.addEventListener("load", fill);
  window.addEventListener("resize", fill);
})();
