(function () {
  'use strict';

  const ARTICLES_URL = '../content/articles.json';
  const CATEGORIES_URL = '../content/categories.json';
  const ARTICLES_PER_PAGE = 6;

  const list = document.querySelector('[data-blog-list]');
  const articleView = document.querySelector('[data-article-view]');
  const searchInput = document.querySelector('[data-search]');
  const categoryFilter = document.querySelector('[data-category-filter]');
  const emptyState = document.querySelector('[data-empty-state]');
  const errorState = document.querySelector('[data-error-state]');
  const resultCount = document.querySelector('[data-result-count]');
  const pagination = document.querySelector('[data-pagination]');
  let currentPage = Math.max(1, Number.parseInt(new URLSearchParams(window.location.search).get('page') || '1', 10) || 1);
  const year = document.querySelector('[data-current-year]');

  if (year) year.textContent = new Date().getFullYear();

  function safeDate(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return 'Fecha no disponible';
    return new Intl.DateTimeFormat('es-AR', { dateStyle: 'long' }).format(date);
  }

  function createElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function safeHttpUrl(value) {
    try {
      const url = new URL(value, window.location.origin);
      return ['https:', 'http:'].includes(url.protocol) ? url.href : '';
    } catch (_) {
      return '';
    }
  }

  function articleUrl(slug) {
    return 'article.html?slug=' + encodeURIComponent(slug);
  }

  function renderCard(article) {
    const card = createElement('article', 'blog-card');

    if (article.coverImage) {
      const imageUrl = safeHttpUrl(article.coverImage);
      if (imageUrl) {
        const image = createElement('img', 'blog-card-image');
        image.src = imageUrl;
        image.alt = article.coverAlt || '';
        image.loading = 'lazy';
        card.appendChild(image);
      }
    }

    const content = createElement('div', 'blog-card-content');
    content.appendChild(createElement('span', 'blog-card-category', article.categoryName || article.category || 'CHINT'));
    content.appendChild(createElement('h3', '', article.title || 'Publicación sin título'));
    content.appendChild(createElement('p', '', article.excerpt || 'Investigación y análisis de CHINT.'));

    const meta = createElement('div', 'blog-card-meta');
    meta.appendChild(createElement('span', '', safeDate(article.publishedAt)));
    if (article.readingMinutes) meta.appendChild(createElement('span', '', article.readingMinutes + ' min de lectura'));
    content.appendChild(meta);

    const link = createElement('a', 'blog-card-link', 'Leer investigación');
    link.href = articleUrl(article.slug);
    content.appendChild(link);
    card.appendChild(content);
    return card;
  }

  function renderListing(articles, categories) {
    const published = articles.filter(article => article.status === 'published');
    const categoryNames = new Map(categories.map(category => [category.slug, category.name]));

    published.forEach(article => {
      article.categoryName = categoryNames.get(article.category) || article.category;
    });

    if (categoryFilter) {
      categories.forEach(category => {
        const option = createElement('option', '', category.name);
        option.value = category.slug;
        categoryFilter.appendChild(option);
      });
    }

    function syncPageUrl() {
      const url = new URL(window.location.href);
      if (currentPage > 1) url.searchParams.set('page', String(currentPage));
      else url.searchParams.delete('page');
      window.history.replaceState({}, '', url);
    }

    function renderPagination(totalPages) {
      if (!pagination) return;
      pagination.replaceChildren();
      pagination.hidden = totalPages <= 1;
      if (totalPages <= 1) return;

      const previous = createElement('button', 'blog-page-button', 'Anterior');
      previous.type = 'button';
      previous.disabled = currentPage === 1;
      previous.setAttribute('aria-label', 'Ir a la página anterior');
      previous.addEventListener('click', () => goToPage(currentPage - 1));
      pagination.appendChild(previous);

      for (let page = 1; page <= totalPages; page += 1) {
        const button = createElement('button', 'blog-page-button', String(page));
        button.type = 'button';
        button.setAttribute('aria-label', 'Ir a la página ' + page);
        if (page === currentPage) {
          button.classList.add('is-current');
          button.setAttribute('aria-current', 'page');
          button.disabled = true;
        }
        button.addEventListener('click', () => goToPage(page));
        pagination.appendChild(button);
      }

      const next = createElement('button', 'blog-page-button', 'Siguiente');
      next.type = 'button';
      next.disabled = currentPage === totalPages;
      next.setAttribute('aria-label', 'Ir a la página siguiente');
      next.addEventListener('click', () => goToPage(currentPage + 1));
      pagination.appendChild(next);
    }

    function goToPage(page) {
      currentPage = page;
      update();
      document.querySelector('.blog-library')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    function update() {
      const query = (searchInput?.value || '').trim().toLocaleLowerCase('es');
      const selectedCategory = categoryFilter?.value || 'all';
      const filtered = published.filter(article => {
        const haystack = [article.title, article.excerpt, article.categoryName, ...(article.tags || [])]
          .join(' ').toLocaleLowerCase('es');
        return (!query || haystack.includes(query)) &&
          (selectedCategory === 'all' || article.category === selectedCategory);
      });

      const totalPages = Math.ceil(filtered.length / ARTICLES_PER_PAGE);
      currentPage = Math.min(currentPage, Math.max(1, totalPages));
      const start = (currentPage - 1) * ARTICLES_PER_PAGE;
      const pageArticles = filtered.slice(start, start + ARTICLES_PER_PAGE);

      list.replaceChildren(...pageArticles.map(renderCard));
      if (resultCount) {
        resultCount.textContent = filtered.length + (filtered.length === 1 ? ' artículo' : ' artículos');
      }
      if (emptyState) emptyState.hidden = filtered.length > 0;
      renderPagination(totalPages);
      syncPageUrl();
      if (emptyState) {
        emptyState.querySelector('h3').textContent = published.length === 0
          ? 'Próximamente'
          : 'No encontramos publicaciones.';
      }
    }

    searchInput?.addEventListener('input', () => { currentPage = 1; update(); });
    categoryFilter?.addEventListener('change', () => { currentPage = 1; update(); });
    window.addEventListener('popstate', () => {
      currentPage = Math.max(1, Number.parseInt(new URLSearchParams(window.location.search).get('page') || '1', 10) || 1);
      update();
    });
    document.querySelectorAll('[data-category-shortcut]').forEach(shortcut => {
      shortcut.addEventListener('click', () => {
        if (!categoryFilter) return;
        currentPage = 1;
        categoryFilter.value = shortcut.dataset.categoryShortcut || 'all';
        categoryFilter.dispatchEvent(new Event('change', { bubbles: true }));
      });
    });
    update();
  }

  function renderArticle(article, categories) {
    const category = categories.find(item => item.slug === article.category);
    document.title = (article.title || 'Investigación') + ' | CHINT — Ideas que explican el presente y anticipan el futuro';

    const description = document.querySelector('meta[name="description"]');
    if (description && article.excerpt) description.content = article.excerpt;

    const categoryLabel = createElement('p', 'blog-card-category', category?.name || article.category || 'CHINT');
    const title = createElement('h1', '', article.title || 'Publicación sin título');
    const lead = createElement('p', 'article-lead', article.excerpt || '');
    const meta = createElement('div', 'article-meta');
    meta.appendChild(createElement('span', '', safeDate(article.publishedAt)));
    if (article.readingMinutes) meta.appendChild(createElement('span', '', article.readingMinutes + ' min de lectura'));

    articleView.replaceChildren(categoryLabel, title, lead, meta);

    if (article.coverImage) {
      const imageUrl = safeHttpUrl(article.coverImage);
      if (imageUrl) {
        const image = createElement('img', 'article-cover');
        image.src = imageUrl;
        image.alt = article.coverAlt || '';
        articleView.appendChild(image);
      }
    }

    (article.sections || []).forEach(section => {
      const wrapper = createElement('section', 'article-section');
      if (section.heading) wrapper.appendChild(createElement('h2', '', section.heading));
      (section.paragraphs || []).forEach(paragraph => wrapper.appendChild(createElement('p', '', paragraph)));
      articleView.appendChild(wrapper);
    });

    if (article.sources?.length) {
      const sourceSection = createElement('section', 'article-sources');
      sourceSection.appendChild(createElement('h2', '', 'Fuentes consultadas'));
      const sourceList = createElement('ul');
      article.sources.forEach(source => {
        const item = createElement('li');
        const href = safeHttpUrl(source.url);
        if (href) {
          const link = createElement('a', '', source.title || href);
          link.href = href;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          item.appendChild(link);
        } else {
          item.textContent = source.title || 'Fuente sin enlace disponible';
        }
        sourceList.appendChild(item);
      });
      sourceSection.appendChild(sourceList);
      articleView.appendChild(sourceSection);
    }
  }

  async function loadContent() {
    try {
      const [articlesResponse, categoriesResponse] = await Promise.all([
        fetch(ARTICLES_URL, { cache: 'no-store' }),
        fetch(CATEGORIES_URL, { cache: 'no-store' })
      ]);
      if (!articlesResponse.ok || !categoriesResponse.ok) throw new Error('No se pudo leer el contenido editorial.');

      const articlesData = await articlesResponse.json();
      const categoriesData = await categoriesResponse.json();
      const articles = Array.isArray(articlesData.articles) ? articlesData.articles : [];
      const categories = Array.isArray(categoriesData.categories) ? categoriesData.categories : [];

      if (list) renderListing(articles, categories);
      if (articleView) {
        const slug = new URLSearchParams(window.location.search).get('slug');
        const article = articles.find(item => item.slug === slug && item.status === 'published');
        if (!article) {
          articleView.hidden = true;
          if (errorState) errorState.hidden = false;
          return;
        }
        renderArticle(article, categories);
      }
    } catch (error) {
      console.error('[CHINT Blog]', error);
      if (errorState) errorState.hidden = false;
      if (list && emptyState) emptyState.hidden = true;
      if (articleView) articleView.hidden = true;
    }
  }

  loadContent();
})();
