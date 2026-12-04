"use strict";
// Runs in <head> before the page paints, so a saved Light or Dark choice never flashes the other theme.
// The choice is kept in this browser only (localStorage); "Auto" follows the device setting.
(function () {
  let t = null;
  try { t = localStorage.getItem("theme"); } catch (e) { /* storage blocked: follow the device */ }
  if (t === "light" || t === "dark") document.documentElement.dataset.theme = t;
})();
