// Loads the plugin source outside Obsidian: a bare stand-in for the `obsidian` module,
// then the src/ files joined exactly as `npm run build` joins them into main.js, and
// returns the pure helpers the plugin exposes for tests.
"use strict";
const Module = require("node:module");
const path = require("node:path");
const { joinSources } = require("../scripts/join.js");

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

const root = path.join(__dirname, "..");
const file = path.join(root, "main.js");
const plugin = new Module(file, module);
plugin.filename = file;
plugin.paths = Module._nodeModulePaths(root);
plugin._compile(joinSources(root), file);

module.exports = plugin.exports.helpers;
