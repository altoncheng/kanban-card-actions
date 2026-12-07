// Loads src/plugin.js outside Obsidian: a bare stand-in for the `obsidian` module, then
// returns the pure helpers the plugin exposes for tests.
"use strict";
const Module = require("node:module");

class Stub {}
const obsidian = {
  Plugin: Stub, Modal: Stub, Menu: Stub, PluginSettingTab: Stub, Setting: Stub,
  FuzzySuggestModal: Stub, SuggestModal: Stub, Notice: Stub, TFile: Stub, TFolder: Stub,
  Platform: {}, parseYaml: () => ({}), setIcon: () => {},
};

const load = Module._load;
Module._load = function (request, ...rest) {
  return request === "obsidian" ? obsidian : load.call(this, request, ...rest);
};

module.exports = require("../src/plugin.js").helpers;
