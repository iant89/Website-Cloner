// Test site script: static patterns the crawler should discover
fetch("/api/data.json");
import("/js/chunk.js");
const img = new URL("/images/dynamic.png", import.meta.url);
console.log("app", img);
