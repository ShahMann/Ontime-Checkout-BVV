const selectors = {
  section: ".js-recently-viewed",
  rowWrapper: ".js-recently-viewed-row-wrapper",
  row: ".js-recently-viewed-row",
  pagination: ".js-recently-viewed-pagination",
  productCard: ".js-product-card",
  slide: ".recently-viewed__col"
};
const STORAGE_KEY = "theme_recently_viewed";
const SHOW_ONCE = 4;
const cardCache = new Map();

const RecentlyViewed = () => {
  const Swiper = window.themeCore.utils.Swiper;
  const classes = {
    ...window.themeCore.utils.cssClasses
  };

  function init(sectionId) {
    const sections = claimSections(sectionId);
    if (!sections.length) {
      return;
    }
    // The product-page tracker writes the same localStorage key on theme:all:loaded.
    // Reading on the next tick picks up that write, including a repeat visit moved to the end.
    window.setTimeout(() => {
      sections.forEach((section) => {
        renderSection(section);
      });
    }, 0);
  }

  function claimSections(sectionId) {
    return getSections(sectionId).filter((section) => {
      if (section.dataset.recentlyViewedState) {
        return false;
      }
      section.dataset.recentlyViewedState = "pending";
      return true;
    });
  }

  function getSections(sectionId) {
    return [...document.querySelectorAll(selectors.section)].filter((section) => {
      return !sectionId || section.closest(`#shopify-section-${sectionId}`);
    });
  }

  async function renderSection(section) {
    const row = section.querySelector(selectors.row);
    if (!row) {
      conceal(section);
      return;
    }
    const handles = readHandles(section);
    if (!handles.length) {
      conceal(section);
      return;
    }
    try {
      const results = await Promise.allSettled(handles.map((handle) => getProductCard(handle)));
      const cards = results
        .filter((result) => result.status === "fulfilled" && result.value)
        .map((result) => result.value);
      if (!cards.length) {
        conceal(section);
        return;
      }
      row.replaceChildren(...cards.map((card) => wrapCard(card)));
      reveal(section);
      if (window.themeCore.LazyLoadImages) {
        window.themeCore.LazyLoadImages.init();
      }
      if (window.themeCore.EventBus) {
        window.themeCore.EventBus.emit("compare-products:init");
      }
      initSlider(section);
      section.dataset.recentlyViewedState = "ready";
    } catch (error) {
      console.error(error);
      conceal(section);
    }
  }

  function readHandles(section) {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        return [];
      }
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        return [];
      }
      const currentHandle = section.dataset.currentHandle;
      const seen = new Set();
      let handles = parsed.filter((handle) => {
        if (typeof handle !== "string" || !handle || handle === currentHandle || seen.has(handle)) {
          return false;
        }
        seen.add(handle);
        return true;
      });
      handles.reverse();
      const limit = Number(section.dataset.limit);
      if (limit > 0) {
        handles = handles.slice(0, limit);
      }
      return handles;
    } catch (error) {
      console.error(error);
      return [];
    }
  }

  function buildCardUrl(handle) {
    const rootUrl = window.themeCore.objects.routes.root_url || "/";
    const normalizedRoot = rootUrl.endsWith("/") ? rootUrl.slice(0, -1) : rootUrl;
    return `${normalizedRoot}/products/${encodeURIComponent(handle)}?view=card`;
  }

  async function getProductCard(handle) {
    if (!cardCache.has(handle)) {
      cardCache.set(handle, fetchCardHtml(handle));
    }
    const html = await cardCache.get(handle);
    if (!html) {
      return null;
    }
    const container = document.createElement("div");
    container.innerHTML = html;
    const card = container.querySelector(selectors.productCard);
    return card || null;
  }

  async function fetchCardHtml(handle) {
    try {
      const response = await fetch(buildCardUrl(handle), { credentials: "same-origin" });
      if (!response.ok) {
        return null;
      }
      const html = await response.text();
      const container = document.createElement("div");
      container.innerHTML = html;
      const card = container.querySelector(selectors.productCard);
      return card ? card.outerHTML : null;
    } catch (error) {
      console.error(error);
      return null;
    }
  }

  function wrapCard(card) {
    const slide = document.createElement("div");
    slide.className = "recently-viewed__col swiper-slide";
    slide.appendChild(card);
    return slide;
  }

  function reveal(section) {
    section.classList.remove(classes.loading);
    section.classList.remove(classes.hidden);
    void section.offsetWidth;
  }

  function conceal(section) {
    section.classList.add(classes.hidden);
    section.classList.add(classes.loading);
    section.dataset.recentlyViewedState = "empty";
  }

  function initSlider(section) {
    const slider = section.querySelector(selectors.rowWrapper);
    const pagination = section.querySelector(selectors.pagination);
    if (!slider || !pagination || typeof Swiper !== "function") {
      conceal(section);
      return;
    }
    const slidesLength = slider.querySelectorAll(selectors.slide).length;
    if (!slidesLength) {
      conceal(section);
      return;
    }
    if (slider.swiper) {
      slider.swiper.destroy(true, true);
    }
    const bulletMessage = section.dataset.paginationBulletMessage || "";
    const paginationBulletMessage = bulletMessage.includes("__INDEX__")
      ? bulletMessage.replaceAll("__INDEX__", "{{index}}")
      : bulletMessage;
    const options = {
      grabCursor: true,
      slidesPerView: 1.25,
      breakpoints: {
        1200: {
          slidesPerView: slidesLength > SHOW_ONCE ? 5 : slidesLength
        },
        768: {
          slidesPerView: 3
        }
      },
      pagination: {
        el: pagination,
        clickable: true,
        bulletElement: "button",
        dynamicBullets: slidesLength > 6
      },
      on: {
        init() {
          section.classList.remove(classes.loading);
        }
      }
    };
    if (paginationBulletMessage) {
      options.a11y = {
        paginationBulletMessage
      };
    }
    new Swiper(slider, options);
  }

  return Object.freeze({
    init
  });
};

const action = () => {
  if (window.themeCore.RecentlyViewed) {
    return;
  }
  window.themeCore.RecentlyViewed = RecentlyViewed();
  window.themeCore.utils.register(window.themeCore.RecentlyViewed, "recently-viewed");
};

if (window.themeCore && window.themeCore.loaded) {
  action();
} else {
  document.addEventListener("theme:all:loaded", action, { once: true });
}
