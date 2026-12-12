(() => {
  const clips = [
    { file: "phoi-mieng-dan-giot-nuoc-tron-voi-ao-om", title: "Mặc áo ôm có lộ viền không?", topic: "styling", duration: "0:40", views: 24, likes: 1, products: [0, 1] },
    { file: "can-canh-mieng-dan-keo-giot-nuoc-thong-hoi", title: "Cận cảnh miếng dán giọt nước", topic: "covers", duration: "0:57", views: 12, likes: 1, products: [0] },
    { file: "vong-lo-thong-hoi-mieng-dan-loc-xoay", title: "Vòng lỗ thông hơi siêu thoáng", topic: "covers", duration: "0:27", views: 6, likes: 0, products: [1] },
    { file: "thu-mieng-dan-nhu-hoa-tron-auria", title: "Thử miếng dán nhũ hoa dáng tròn", topic: "covers", duration: "0:42", views: 0, likes: 0, products: [1] },
    { file: "phoi-mieng-dan-tron-thong-hoi-voi-ao-trang", title: "Phối miếng dán tròn với áo trắng", topic: "styling", duration: "0:27", views: 5, likes: 0, products: [1] },
    { file: "phoi-mieng-dan-keo-giot-nuoc-voi-ao-hai-day", title: "Phối miếng dán với áo hai dây", topic: "styling", duration: "0:53", views: 18, likes: 3, products: [0] },
  ];
  const products = [
    { title: "Miếng dán giọt nước", slug: "mieng-dan-giot-nuoc-tron", price: 189000, image: "./auria-edit/can-canh-cap-mieng-dan-giot-nuoc.webp" },
    { title: "Miếng dán tròn siêu mỏng", slug: "mieng-dan-nhu-hoa-tron", price: 159000, image: "/banners/product-gallery/mieng-dan-nhu-hoa-tron-neutral.webp" },
  ];
  const topicLabels = { all: "Tất cả", covers: "Miếng dán", styling: "Phối đồ" };
  const money = new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" });
  const byId = (id) => document.getElementById(id);
  const phone = byId("phone");
  const video = byId("video");
  const veil = phone.querySelector(".veil");
  const tabs = [...document.querySelectorAll('[role="tab"]')];
  const likes = new Set();
  const cart = new Map();
  let active = clips[0];
  let topic = "all";
  let sort = "newest";
  let productIndex = 0;
  let panel;
  let opener;
  let clean = false;
  let collapsed = false;
  let color = "Da sáng";
  let size = "Cup A–B";
  let quantity = 1;
  let noticeTimer;
  let ignorePlay = false;

  function selectedProduct() {
    return products[active.products[productIndex]];
  }

  function showStatus(message) {
    byId("status").textContent = message;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { byId("status").textContent = ""; }, 2300);
  }

  function play() {
    void video.play().catch(() => {});
  }

  function sortedClips() {
    return clips.filter((clip) => topic === "all" || clip.topic === topic)
      .sort((a, b) => sort === "views" ? b.views - a.views : sort === "likes"
        ? b.likes + Number(likes.has(b)) - a.likes - Number(likes.has(a)) : clips.indexOf(a) - clips.indexOf(b));
  }

  function setPressed(attribute, value) {
    phone.querySelectorAll(`[data-${attribute}]`).forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset[attribute] === String(value)));
    });
  }

  function renderPlaylist() {
    setPressed("topic", topic);
    setPressed("sort", sort);
    byId("sort").value = sort;
    byId("playlist-sort").value = sort;
    const list = sortedClips();
    byId("playlist-count").textContent = `${list.length} video`;
    phone.querySelector(".playlist-trigger").textContent = `${topicLabels[topic]} (${list.length}) ▾`;
    byId("playlist-grid").replaceChildren(...list.map((clip) => {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.clip = clip.file;
      if (clip === active) button.setAttribute("aria-current", "true");
      button.style.backgroundImage = `linear-gradient(transparent 20%, #000d), url("./auria-edit/${clip.file}.webp")`;
      const duration = document.createElement("small");
      duration.textContent = clip === active ? `Đang phát · ${clip.duration}` : clip.duration;
      const title = document.createElement("strong");
      title.textContent = clip.title;
      const counts = document.createElement("small");
      counts.textContent = `◉ ${clip.views} · ♡ ${clip.likes + Number(likes.has(clip))}`;
      button.append(duration, title, counts);
      return button;
    }));
  }

  function renderProduct() {
    const product = selectedProduct();
    byId("view-product").href = `/vi/products/${product.slug}#top`;
    phone.querySelectorAll(".product-name").forEach((element) => { element.textContent = product.title; });
    phone.querySelectorAll(".product-price").forEach((element) => { element.textContent = money.format(product.price); });
    phone.querySelectorAll(".product-img").forEach((element) => { element.src = product.image; });
    byId("product-card").hidden = collapsed;
    byId("product-pill").hidden = !collapsed;
    byId("product-dots").replaceChildren(...active.products.map((id, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.product = index;
      button.setAttribute("aria-label", products[id].title);
      button.setAttribute("aria-pressed", String(index === productIndex));
      button.textContent = "●";
      button.hidden = active.products.length < 2;
      return button;
    }));
  }

  function renderLikes() {
    const liked = likes.has(active);
    byId("like").setAttribute("aria-pressed", String(liked));
    byId("like").firstElementChild.textContent = liked ? "♥" : "♡";
    byId("like-count").textContent = active.likes + Number(liked);
  }

  function selectClip(clip) {
    if (active !== clip || !video.getAttribute("src")) {
      active = clip;
      productIndex = 0;
      collapsed = false;
      video.poster = `./auria-edit/${clip.file}.webp`;
      video.src = `./auria-edit/${clip.file}.mp4`;
      byId("caption").textContent = clip.title;
      renderProduct();
      renderLikes();
      renderPlaylist();
    }
    play();
  }

  function step(direction) {
    const list = sortedClips();
    const index = list.indexOf(active);
    selectClip(list[(index + direction + list.length) % list.length]);
  }

  function renderCart() {
    let count = 0;
    let total = 0;
    const items = [...cart.values()].map(({ product, variant, amount }) => {
      count += amount;
      total += product.price * amount;
      const row = document.createElement("li");
      row.textContent = `${amount} × ${product.title} · ${variant} · ${money.format(product.price * amount)}`;
      return row;
    });
    if (!items.length) {
      const empty = document.createElement("li");
      empty.textContent = "Giỏ hàng mẫu đang trống.";
      items.push(empty);
    }
    byId("cart-count").textContent = count;
    byId("cart-count").parentElement.setAttribute("aria-label", `Giỏ mẫu (${count})`);
    byId("cart-items").replaceChildren(...items);
    byId("cart-total").textContent = money.format(total);
  }

  function setPanel(next, trigger) {
    if (panel) byId(panel).hidden = true;
    if (trigger) opener = trigger;
    panel = next;
    const open = Boolean(next);
    phone.dataset.panel = next ?? "";
    veil.hidden = !open;
    byId("hud").inert = open || clean;
    byId("clean-exit").hidden = !clean;
    phone.querySelectorAll("[data-open]").forEach((button) => button.setAttribute("aria-expanded", String(Boolean(next && button.dataset.open === next))));
    if (!next) {
      if (clean) byId("clean-exit").focus();
      else opener?.focus();
      return;
    }
    if (next === "playlist") renderPlaylist();
    if (next === "purchase") {
      quantity = 1;
      byId("quantity").value = quantity;
      renderProduct();
    }
    if (next === "cart") renderCart();
    const dialog = byId(next);
    dialog.hidden = false;
    dialog.querySelector('button[data-action="close"]').focus();
  }

  function setTab(tab, next) {
    tabs.forEach((button) => {
      const selected = button === tab;
      button.setAttribute("aria-selected", String(selected));
      button.tabIndex = selected ? 0 : -1;
      byId(button.getAttribute("aria-controls")).hidden = !selected;
    });
    if (tab.id === "prototype-tab") {
      selectClip(active);
      if (next && next !== "playback") {
        clean = false;
        byId("clean").checked = false;
        byId("hud").classList.remove("clean");
        setPanel(next, tab);
      }
    } else {
      setPanel();
      video.pause();
      tab.focus();
    }
  }

  function setAudio(enabled) {
    video.muted = !enabled;
    byId("audio").checked = enabled;
    byId("mute").setAttribute("aria-pressed", String(!enabled));
    byId("mute").textContent = enabled ? "♫" : "♩";
  }

  document.querySelectorAll("[data-preview]").forEach((button) => button.addEventListener("click", () => {
    setTab(byId("prototype-tab"), button.dataset.preview);
    if (button.dataset.preview === "playback") byId("prototype-tab").focus();
  }));
  tabs.forEach((tab) => {
    tab.addEventListener("click", () => setTab(tab));
    tab.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      const other = tabs.find((button) => button !== tab);
      setTab(other);
      other.focus();
    });
  });

  byId("play").addEventListener("click", () => {
    if (ignorePlay) return;
    if (video.paused) play();
    else video.pause();
  });
  for (const event of ["play", "pause"]) {
    video.addEventListener(event, () => {
      byId("play").firstElementChild.hidden = !video.paused;
      byId("play").setAttribute("aria-label", video.paused ? "Phát video" : "Tạm dừng video");
    });
  }
  video.addEventListener("timeupdate", () => {
    if (!Number.isFinite(video.duration)) return;
    byId("seek").max = video.duration;
    byId("seek").value = video.currentTime;
  });
  video.addEventListener("ended", () => {
    if (byId("autoplay").checked && !panel) step(1);
    else { video.currentTime = 0; play(); }
  });
  byId("seek").addEventListener("input", (event) => { video.currentTime = event.target.valueAsNumber; });
  byId("audio").addEventListener("change", (event) => setAudio(event.target.checked));
  byId("sort").addEventListener("change", (event) => { sort = event.target.value; renderPlaylist(); });
  byId("playlist-sort").addEventListener("change", (event) => { sort = event.target.value; renderPlaylist(); });
  byId("clean").addEventListener("change", (event) => {
    clean = event.target.checked;
    byId("hud").classList.toggle("clean", clean);
    setPanel();
  });

  function act(action) {
    switch (action) {
      case "exit": setTab(byId("flow-tab")); break;
      case "close": setPanel(); break;
      case "mute": setAudio(video.muted); break;
      case "like":
        if (likes.has(active)) likes.delete(active);
        else likes.add(active);
        renderLikes();
        break;
      case "share":
        navigator.clipboard?.writeText(location.href).then(() => showStatus("Đã sao chép liên kết."), () => showStatus("Không thể sao chép liên kết."));
        break;
      case "collapse": collapsed = true; renderProduct(); byId("product-pill").focus(); break;
      case "expand": collapsed = false; renderProduct(); phone.querySelector('[data-action="collapse"]').focus(); break;
      case "clean-exit":
        clean = false;
        byId("clean").checked = false;
        byId("hud").classList.remove("clean");
        setPanel();
        break;
      case "minus":
      case "plus":
        quantity = Math.max(1, Math.min(10, quantity + (action === "plus" ? 1 : -1)));
        byId("quantity").value = quantity;
        break;
      case "add": {
        const product = selectedProduct();
        const variant = `${color} · ${size}`;
        const key = `${product.title} / ${variant}`;
        const amount = quantity + (cart.get(key)?.amount ?? 0);
        cart.set(key, { product, variant, amount });
        renderCart();
        setPanel();
        showStatus(`Đã thêm ${quantity} vào giỏ.`);
        break;
      }
    }
  }

  phone.addEventListener("click", (event) => {
    const target = event.target.closest("button, .veil");
    if (!target) return;
    const { action, open, clip, topic: nextTopic, sort: nextSort, product, speed, color: nextColor, size: nextSize } = target.dataset;
    if (open) setPanel(open, target);
    else if (action) act(action);
    else if (clip) { selectClip(clips.find((item) => item.file === clip)); setPanel(); }
    else if (nextTopic) { topic = nextTopic; renderPlaylist(); }
    else if (nextSort) { sort = nextSort; renderPlaylist(); }
    else if (product !== undefined) { productIndex = Number(product); renderProduct(); phone.querySelector(`[data-product="${product}"]`).focus(); }
    else if (speed) { video.playbackRate = Number(speed); setPressed("speed", speed); }
    else if (nextColor) { color = nextColor; setPressed("color", color); }
    else if (nextSize) { size = nextSize; setPressed("size", size); }
  });

  document.querySelector('[data-action="previous"]').addEventListener("click", () => { if (!panel) step(-1); });
  document.querySelector('[data-action="next"]').addEventListener("click", () => { if (!panel) step(1); });
  document.addEventListener("keydown", (event) => {
    if (byId("prototype").hidden) return;
    if (event.key === "Escape" && panel) setPanel();
    if (event.key !== "Tab" || !panel) return;
    const controls = [...byId(panel).querySelectorAll("button, input, select, a[href]")].filter((control) => control.getClientRects().length);
    const first = controls.at(0);
    const last = controls.at(-1);
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  });

  function drag(element, onEnd) {
    let start;
    element.addEventListener("pointerdown", (event) => {
      if (!event.isPrimary || event.button !== 0 || (element !== event.target && event.target.closest("button"))) return;
      start = { x: event.clientX, y: event.clientY };
      element.setPointerCapture(event.pointerId);
    });
    element.addEventListener("pointercancel", () => { start = undefined; });
    element.addEventListener("pointerup", (event) => {
      if (start) onEnd(event.clientX - start.x, event.clientY - start.y);
      start = undefined;
    });
  }

  drag(byId("play"), (x, y) => {
    if (Math.abs(y) < 42 || Math.abs(y) < Math.abs(x)) return;
    ignorePlay = true;
    step(y < 0 ? 1 : -1);
    setTimeout(() => { ignorePlay = false; }, 0);
  });
  drag(byId("product-card"), (x, y) => {
    if (Math.abs(x) < 32 || Math.abs(x) < Math.abs(y)) return;
    const count = active.products.length;
    productIndex = (productIndex + (x < 0 ? 1 : -1) + count) % count;
    renderProduct();
  });
  phone.querySelectorAll("[data-drag]").forEach((handle) => drag(handle, (_x, y) => { if (y > 38) setPanel(); }));
  const playlistHandle = phone.querySelector('.rail [data-open="playlist"]');
  drag(playlistHandle, (_x, y) => { if (y < -38) setPanel("playlist", playlistHandle); });
})();
