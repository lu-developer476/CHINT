(function () {
  const footer = document.querySelector('[data-site-footer]');

  if (!footer) {
    return;
  }

  const copyright = document.createElement('h6');
  copyright.className = 'site-footer-copy';

  const year = new Date().getFullYear();
  copyright.append(
    document.createTextNode('© ' + year + ' Todos los derechos reservados - Diseño y Programación realizado por ')
  );

  const authorLink = document.createElement('a');
  authorLink.href = 'https://www.linkedin.com/in/l-montenegro/';
  authorLink.target = '_blank';
  authorLink.rel = 'noopener noreferrer';
  authorLink.textContent = 'Lucas Montenegro';

  copyright.append(authorLink, document.createTextNode(' ®'));
  footer.append(copyright);
})();