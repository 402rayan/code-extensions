"use strict";

const sink = document.getElementById("sink");

chrome.runtime.onMessage.addListener((msg) => {
  if (!msg || msg.target !== "offscreen" || msg.type !== "copy") return;
  sink.value = msg.text;
  sink.select();
  document.execCommand("copy");
  sink.value = "";
});
