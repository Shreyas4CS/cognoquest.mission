/* CognoScript for Node: require('./js/cognoscript') loads every part in order.
   (The browser loads the same files with <script> tags.) */
require('./errors.js');
require('./tokenizer.js');
require('./builtins.js');
require('./parser.js');
require('./interpreter.js');
require('./simulator.js');
module.exports = globalThis.CognoScript;
