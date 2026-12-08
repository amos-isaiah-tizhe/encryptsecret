// Highlight the download card that matches the visitor's device.
const ua = navigator.userAgent;
const os = /android/i.test(ua) ? "android" : /iphone|ipad|ipod/i.test(ua) ? "ios" : /windows/i.test(ua) ? "windows" : "web";
const card = document.querySelector(`.dl-card[data-os="${os}"]`);
if (card) { card.classList.add("is-recommended"); card.parentElement.prepend(card); }
