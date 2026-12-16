import { bakeOutfit } from './outfit.js';

self.onmessage = ({ data }) => {
  const { outfit, transfer } = bakeOutfit(data);
  self.postMessage(outfit, transfer);
};
