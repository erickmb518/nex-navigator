// src/panel/theme.js - nexNation theme of the panel, applied before the first paint (classic script, not a module).
//
// The theme is the person's choice in every nexNation product: the cookie "nexnation-theme" of nexnation.ai (light or
// dark). The panel shows the last value it saw right away (localStorage), then reads the cookie with chrome.cookies and
// follows its changes. Without a value the theme is dark, the nexNation default.
(function () {
  var KEY = "nexnation-theme";
  var root = document.documentElement;
  function apply(value) {
    var theme = value === "light" || value === "dark" ? value : "dark";
    root.setAttribute("data-theme", theme);
    try { localStorage.setItem(KEY, theme); } catch (e) { /* storage blocked: keep the attribute only */ }
  }
  var saved = null;
  try { saved = localStorage.getItem(KEY); } catch (e) { saved = null; }
  apply(saved);
  if (!(window.chrome && chrome.cookies)) return;
  function pick(cookies) {
    var own = cookies.filter(function (c) { return /(^|\.)nexnation\.ai$/.test(c.domain.replace(/^\./, "")); });
    return (own[0] || cookies[0] || {}).value;
  }
  chrome.cookies.getAll({ name: KEY }).then(function (cookies) {
    var value = pick(cookies);
    if (value) apply(value);
  }).catch(function () { /* no access to cookies: keep the saved theme */ });
  chrome.cookies.onChanged.addListener(function (change) {
    if (change.cookie.name === KEY && !change.removed) apply(change.cookie.value);
  });
})();
