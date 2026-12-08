(function () {
  "use strict";
  // Older shared hashes continue to point to sections of this same page.
  var aliases = { work: "publications", journey: "experience", internships: "experience", research: "about" };
  var target = aliases[window.location.hash.slice(1)];
  if (target) window.location.replace("#" + target);

  const photoViewer = document.getElementById("life-photo-viewer");
  if (photoViewer) {
    const preview = new Image();
    const closeButton = photoViewer.querySelector(".life-photo-close");
    photoViewer.append(preview);

    document.getElementById("life").addEventListener("click", (event) => {
      const thumbnail = event.target.closest(".life-photo-grid button")?.querySelector("img");
      if (!thumbnail) return;
      preview.alt = thumbnail.alt;
      preview.src = thumbnail.currentSrc || thumbnail.src;
      photoViewer.showModal();
    });
    photoViewer.addEventListener("click", (event) => {
      if (event.target === photoViewer || event.target === closeButton) photoViewer.close();
    });
  }

  const navigation = document.querySelector(".section-navigation");
  if (!navigation) return;

  const sections = Array.from(navigation.querySelectorAll(".section-links a"), (link) => ({
    link,
    section: document.getElementById(link.hash.slice(1))
  })).filter(({ section }) => section);
  let active;
  let frame;

  function updateNavigation() {
    const offset = navigation.offsetHeight + 24;
    const visible = sections.reduce((closest, entry) => {
      const top = entry.section.getBoundingClientRect().top;
      return top <= offset && (!closest || top > closest.top) ? { link: entry.link, top } : closest;
    }, null);
    const atBottom = window.scrollY > 0 &&
      Math.ceil(window.scrollY + window.innerHeight) >= document.documentElement.scrollHeight;
    const requested = atBottom && sections.find(({ link, section }) =>
      link.hash === window.location.hash && section.getBoundingClientRect().top < window.innerHeight);
    const next = atBottom ? requested?.link ?? sections[sections.length - 1]?.link : visible?.link;
    if (next === active) return;
    active?.removeAttribute("aria-current");
    active = next;
    active?.setAttribute("aria-current", "location");
  }

  function scheduleNavigation() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = undefined;
      updateNavigation();
    });
  }

  window.addEventListener("scroll", scheduleNavigation, { passive: true });
  window.addEventListener("resize", scheduleNavigation);
  window.addEventListener("load", scheduleNavigation);
  updateNavigation();
})();
