(() => {
  'use strict';
  function usage(method, ...args) {
    try { window.Analytics?.[method]?.(...args); } catch (_) {}
  }
  const books = window.BOOKSHELF;
  const shelves = window.STORY_COLLECTIONS.map(item => ({
    ...item, books: books.filter(book => book.shelf === item.id)
  })).filter(shelf => shelf.books.length);
  const all = { id:'all-books', title:'All books', titleZh:'全部故事書', books };
  const categories = document.getElementById('categories');
  const dialog = document.getElementById('collection');
  const title = document.getElementById('collection-title');
  const grid = document.getElementById('grid');
  const close = document.getElementById('close');
  const pageTitle = document.title;
  const offsets = new Map();
  let current;

  function make(tag, className, content) {
    const el = document.createElement(tag);
    el.className = className;
    if (content) el.textContent = content;
    return el;
  }
  function nameplate(item) {
    const name = make('span', 'name');
    const zh = make('span', 'translation', item.titleZh);
    zh.lang = 'zh-Hant';
    name.append(make('strong', '', item.title), zh);
    return name;
  }
  function picture(book, lazy) {
    const cover = make('img', 'cover');
    cover.alt = '';
    if (lazy) cover.loading = 'lazy';
    cover.src = book.cover;
    return cover;
  }
  function categoryCard(shelf) {
    const link = make('a', 'category');
    link.href = '#' + shelf.id;
    link.dataset.shelf = shelf.id;
    link.setAttribute('aria-haspopup', 'dialog');
    link.setAttribute('aria-controls', dialog.id);
    const count = shelf.books.length;
    const footer = make('span', 'count', count + (count === 1 ? ' book' : ' books'));
    footer.append(make('span', 'arrow'));
    link.append(picture(shelf.books[0], false), nameplate(shelf), footer);
    return link;
  }
  function bookCard(book) {
    const link = make('a', 'card');
    link.href = book.href;
    link.dataset.shelf = book.shelf;
    link.append(picture(book, true), nameplate(book));
    if (book.reading) {
      const label = book.reading === 'narrated' ? 'Narrated · 朗讀' : 'Read together · 共讀';
      link.append(make('span', 'reading', label));
    }
    return link;
  }
  for (const shelf of shelves) categories.append(categoryCard(shelf));

  // Keep a separate scrolling area per collection. Remember the visible row
  // on the browser history entry as well, for a return from a book without bfcache.
  function showShelf() {
    const id = location.hash.slice(1);
    const shelf = id === all.id ? all : shelves.find(item => item.id === id);
    if (current === shelf) return;
    if (current) offsets.set(current.id, grid.scrollTop);
    current = shelf;
    usage('track', 'shelf_view', { shelf: shelf ? shelf.id : 'home' });
    if (!shelf) {
      if (dialog.open) dialog.close();
      document.title = pageTitle;
      return;
    }
    document.title = shelf.title + ' · ' + pageTitle;
    dialog.dataset.shelf = id;
    title.replaceChildren(nameplate(shelf));
    grid.replaceChildren(...shelf.books.map(bookCard));
    if (!dialog.open) dialog.showModal();
    grid.scrollTop = history.state?.row ?? offsets.get(id) ?? 0;
  }
  function dismiss() {
    if (history.state?.fromShelf) {
      history.back();
    } else {
      // A bookmarked collection should close to our home screen.
      history.replaceState(null, '', location.pathname + location.search);
      showShelf();
    }
  }
  document.querySelector('.shelf').addEventListener('click', event => {
    const link = event.target.closest('a[href^="#"]');
    if (!link || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    history.pushState({ fromShelf:true }, '', link.hash);
    showShelf();
  });
  grid.addEventListener('click', event => {
    if (event.target.closest('a')) {
      history.replaceState({ ...history.state, row:grid.scrollTop }, '', location.href);
    }
  });
  close.addEventListener('click', dismiss);
  dialog.addEventListener('cancel', event => { event.preventDefault(); dismiss(); });
  dialog.addEventListener('click', event => { if (event.target === dialog) dismiss(); });
  window.addEventListener('hashchange', showShelf);
  window.addEventListener('pageshow', event => {
    showShelf();
    if (event.persisted) usage('track', 'shelf_view', { shelf: current ? current.id : 'home' });
  });
  showShelf();
  if (!current) usage('track', 'shelf_view', { shelf: 'home' });
})();
