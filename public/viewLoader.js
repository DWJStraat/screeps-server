window.ViewLoader = {
  async loadAll() {
    const slots = document.querySelectorAll('[data-view]');
    const tasks = Array.from(slots).map(async (el) => {
      const url = el.getAttribute('data-view');
      const res = await fetch(url);
      if (res.ok) {
        el.innerHTML = await res.text();
      } else {
        el.innerHTML = `<div class="panel" style="color:var(--danger)">Failed to load view: ${url}</div>`;
      }
    });
    await Promise.all(tasks);
  }
};
