var __getOwnPropNames = Object.getOwnPropertyNames;
var __commonJS = (cb, mod) => function __require() {
  try {
    return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
  } catch (e) {
    throw mod = 0, e;
  }
};

// node_modules/ws/lib/constants.js
var require_constants = __commonJS({
  "node_modules/ws/lib/constants.js"(exports2, module2) {
    "use strict";
    var BINARY_TYPES = ["nodebuffer", "arraybuffer", "fragments"];
    var hasBlob = typeof Blob !== "undefined";
    if (hasBlob) BINARY_TYPES.push("blob");
    module2.exports = {
      BINARY_TYPES,
      CLOSE_TIMEOUT: 3e4,
      EMPTY_BUFFER: Buffer.alloc(0),
      GUID: "258EAFA5-E914-47DA-95CA-C5AB0DC85B11",
      hasBlob,
      kForOnEventAttribute: /* @__PURE__ */ Symbol("kIsForOnEventAttribute"),
      kListener: /* @__PURE__ */ Symbol("kListener"),
      kStatusCode: /* @__PURE__ */ Symbol("status-code"),
      kWebSocket: /* @__PURE__ */ Symbol("websocket"),
      NOOP: () => {
      }
    };
  }
});

// node_modules/ws/lib/buffer-util.js
var require_buffer_util = __commonJS({
  "node_modules/ws/lib/buffer-util.js"(exports2, module2) {
    "use strict";
    var { EMPTY_BUFFER } = require_constants();
    var FastBuffer = Buffer[Symbol.species];
    function concat(list, totalLength) {
      if (list.length === 0) return EMPTY_BUFFER;
      if (list.length === 1) return list[0];
      const target = Buffer.allocUnsafe(totalLength);
      let offset = 0;
      for (let i = 0; i < list.length; i++) {
        const buf = list[i];
        target.set(buf, offset);
        offset += buf.length;
      }
      if (offset < totalLength) {
        return new FastBuffer(target.buffer, target.byteOffset, offset);
      }
      return target;
    }
    function _mask(source, mask, output, offset, length) {
      for (let i = 0; i < length; i++) {
        output[offset + i] = source[i] ^ mask[i & 3];
      }
    }
    function _unmask(buffer, mask) {
      for (let i = 0; i < buffer.length; i++) {
        buffer[i] ^= mask[i & 3];
      }
    }
    function toArrayBuffer(buf) {
      if (buf.length === buf.buffer.byteLength) {
        return buf.buffer;
      }
      return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length);
    }
    function toBuffer(data) {
      toBuffer.readOnly = true;
      if (Buffer.isBuffer(data)) return data;
      let buf;
      if (data instanceof ArrayBuffer) {
        buf = new FastBuffer(data);
      } else if (ArrayBuffer.isView(data)) {
        buf = new FastBuffer(data.buffer, data.byteOffset, data.byteLength);
      } else {
        buf = Buffer.from(data);
        toBuffer.readOnly = false;
      }
      return buf;
    }
    module2.exports = {
      concat,
      mask: _mask,
      toArrayBuffer,
      toBuffer,
      unmask: _unmask
    };
    if (!process.env.WS_NO_BUFFER_UTIL) {
      try {
        const bufferUtil = require("bufferutil");
        module2.exports.mask = function(source, mask, output, offset, length) {
          if (length < 48) _mask(source, mask, output, offset, length);
          else bufferUtil.mask(source, mask, output, offset, length);
        };
        module2.exports.unmask = function(buffer, mask) {
          if (buffer.length < 32) _unmask(buffer, mask);
          else bufferUtil.unmask(buffer, mask);
        };
      } catch (e) {
      }
    }
  }
});

// node_modules/ws/lib/limiter.js
var require_limiter = __commonJS({
  "node_modules/ws/lib/limiter.js"(exports2, module2) {
    "use strict";
    var kDone = /* @__PURE__ */ Symbol("kDone");
    var kRun = /* @__PURE__ */ Symbol("kRun");
    var Limiter = class {
      /**
       * Creates a new `Limiter`.
       *
       * @param {Number} [concurrency=Infinity] The maximum number of jobs allowed
       *     to run concurrently
       */
      constructor(concurrency) {
        this[kDone] = () => {
          this.pending--;
          this[kRun]();
        };
        this.concurrency = concurrency || Infinity;
        this.jobs = [];
        this.pending = 0;
      }
      /**
       * Adds a job to the queue.
       *
       * @param {Function} job The job to run
       * @public
       */
      add(job) {
        this.jobs.push(job);
        this[kRun]();
      }
      /**
       * Removes a job from the queue and runs it if possible.
       *
       * @private
       */
      [kRun]() {
        if (this.pending === this.concurrency) return;
        if (this.jobs.length) {
          const job = this.jobs.shift();
          this.pending++;
          job(this[kDone]);
        }
      }
    };
    module2.exports = Limiter;
  }
});

// node_modules/ws/lib/permessage-deflate.js
var require_permessage_deflate = __commonJS({
  "node_modules/ws/lib/permessage-deflate.js"(exports2, module2) {
    "use strict";
    var zlib = require("zlib");
    var bufferUtil = require_buffer_util();
    var Limiter = require_limiter();
    var { kStatusCode } = require_constants();
    var FastBuffer = Buffer[Symbol.species];
    var TRAILER = Buffer.from([0, 0, 255, 255]);
    var kPerMessageDeflate = /* @__PURE__ */ Symbol("permessage-deflate");
    var kTotalLength = /* @__PURE__ */ Symbol("total-length");
    var kCallback = /* @__PURE__ */ Symbol("callback");
    var kBuffers = /* @__PURE__ */ Symbol("buffers");
    var kError = /* @__PURE__ */ Symbol("error");
    var zlibLimiter;
    var PerMessageDeflate = class {
      /**
       * Creates a PerMessageDeflate instance.
       *
       * @param {Object} [options] Configuration options
       * @param {(Boolean|Number)} [options.clientMaxWindowBits] Advertise support
       *     for, or request, a custom client window size
       * @param {Boolean} [options.clientNoContextTakeover=false] Advertise/
       *     acknowledge disabling of client context takeover
       * @param {Number} [options.concurrencyLimit=10] The number of concurrent
       *     calls to zlib
       * @param {Boolean} [options.isServer=false] Create the instance in either
       *     server or client mode
       * @param {Number} [options.maxPayload=0] The maximum allowed message length
       * @param {(Boolean|Number)} [options.serverMaxWindowBits] Request/confirm the
       *     use of a custom server window size
       * @param {Boolean} [options.serverNoContextTakeover=false] Request/accept
       *     disabling of server context takeover
       * @param {Number} [options.threshold=1024] Size (in bytes) below which
       *     messages should not be compressed if context takeover is disabled
       * @param {Object} [options.zlibDeflateOptions] Options to pass to zlib on
       *     deflate
       * @param {Object} [options.zlibInflateOptions] Options to pass to zlib on
       *     inflate
       */
      constructor(options) {
        this._options = options || {};
        this._threshold = this._options.threshold !== void 0 ? this._options.threshold : 1024;
        this._maxPayload = this._options.maxPayload | 0;
        this._isServer = !!this._options.isServer;
        this._deflate = null;
        this._inflate = null;
        this.params = null;
        if (!zlibLimiter) {
          const concurrency = this._options.concurrencyLimit !== void 0 ? this._options.concurrencyLimit : 10;
          zlibLimiter = new Limiter(concurrency);
        }
      }
      /**
       * @type {String}
       */
      static get extensionName() {
        return "permessage-deflate";
      }
      /**
       * Create an extension negotiation offer.
       *
       * @return {Object} Extension parameters
       * @public
       */
      offer() {
        const params = {};
        if (this._options.serverNoContextTakeover) {
          params.server_no_context_takeover = true;
        }
        if (this._options.clientNoContextTakeover) {
          params.client_no_context_takeover = true;
        }
        if (this._options.serverMaxWindowBits) {
          params.server_max_window_bits = this._options.serverMaxWindowBits;
        }
        if (this._options.clientMaxWindowBits) {
          params.client_max_window_bits = this._options.clientMaxWindowBits;
        } else if (this._options.clientMaxWindowBits == null) {
          params.client_max_window_bits = true;
        }
        return params;
      }
      /**
       * Accept an extension negotiation offer/response.
       *
       * @param {Array} configurations The extension negotiation offers/reponse
       * @return {Object} Accepted configuration
       * @public
       */
      accept(configurations) {
        configurations = this.normalizeParams(configurations);
        this.params = this._isServer ? this.acceptAsServer(configurations) : this.acceptAsClient(configurations);
        return this.params;
      }
      /**
       * Releases all resources used by the extension.
       *
       * @public
       */
      cleanup() {
        if (this._inflate) {
          this._inflate.close();
          this._inflate = null;
        }
        if (this._deflate) {
          const callback = this._deflate[kCallback];
          this._deflate.close();
          this._deflate = null;
          if (callback) {
            callback(
              new Error(
                "The deflate stream was closed while data was being processed"
              )
            );
          }
        }
      }
      /**
       *  Accept an extension negotiation offer.
       *
       * @param {Array} offers The extension negotiation offers
       * @return {Object} Accepted configuration
       * @private
       */
      acceptAsServer(offers) {
        const opts = this._options;
        const accepted = offers.find((params) => {
          if (opts.serverNoContextTakeover === false && params.server_no_context_takeover || params.server_max_window_bits && (opts.serverMaxWindowBits === false || typeof opts.serverMaxWindowBits === "number" && opts.serverMaxWindowBits > params.server_max_window_bits) || typeof opts.clientMaxWindowBits === "number" && (typeof params.client_max_window_bits === "number" ? opts.clientMaxWindowBits > params.client_max_window_bits : !params.client_max_window_bits)) {
            return false;
          }
          return true;
        });
        if (!accepted) {
          throw new Error("None of the extension offers can be accepted");
        }
        if (opts.serverNoContextTakeover) {
          accepted.server_no_context_takeover = true;
        }
        if (opts.clientNoContextTakeover) {
          accepted.client_no_context_takeover = true;
        }
        if (typeof opts.serverMaxWindowBits === "number") {
          accepted.server_max_window_bits = opts.serverMaxWindowBits;
        }
        if (typeof opts.clientMaxWindowBits === "number") {
          accepted.client_max_window_bits = opts.clientMaxWindowBits;
        } else if (accepted.client_max_window_bits === true || opts.clientMaxWindowBits === false) {
          delete accepted.client_max_window_bits;
        }
        return accepted;
      }
      /**
       * Accept the extension negotiation response.
       *
       * @param {Array} response The extension negotiation response
       * @return {Object} Accepted configuration
       * @private
       */
      acceptAsClient(response) {
        const params = response[0];
        if (this._options.clientNoContextTakeover === false && params.client_no_context_takeover) {
          throw new Error('Unexpected parameter "client_no_context_takeover"');
        }
        if (!params.client_max_window_bits) {
          if (typeof this._options.clientMaxWindowBits === "number") {
            params.client_max_window_bits = this._options.clientMaxWindowBits;
          }
        } else if (this._options.clientMaxWindowBits === false || typeof this._options.clientMaxWindowBits === "number" && params.client_max_window_bits > this._options.clientMaxWindowBits) {
          throw new Error(
            'Unexpected or invalid parameter "client_max_window_bits"'
          );
        }
        return params;
      }
      /**
       * Normalize parameters.
       *
       * @param {Array} configurations The extension negotiation offers/reponse
       * @return {Array} The offers/response with normalized parameters
       * @private
       */
      normalizeParams(configurations) {
        configurations.forEach((params) => {
          Object.keys(params).forEach((key) => {
            let value = params[key];
            if (value.length > 1) {
              throw new Error(`Parameter "${key}" must have only a single value`);
            }
            value = value[0];
            if (key === "client_max_window_bits") {
              if (value !== true) {
                const num = +value;
                if (!Number.isInteger(num) || num < 8 || num > 15) {
                  throw new TypeError(
                    `Invalid value for parameter "${key}": ${value}`
                  );
                }
                value = num;
              } else if (!this._isServer) {
                throw new TypeError(
                  `Invalid value for parameter "${key}": ${value}`
                );
              }
            } else if (key === "server_max_window_bits") {
              const num = +value;
              if (!Number.isInteger(num) || num < 8 || num > 15) {
                throw new TypeError(
                  `Invalid value for parameter "${key}": ${value}`
                );
              }
              value = num;
            } else if (key === "client_no_context_takeover" || key === "server_no_context_takeover") {
              if (value !== true) {
                throw new TypeError(
                  `Invalid value for parameter "${key}": ${value}`
                );
              }
            } else {
              throw new Error(`Unknown parameter "${key}"`);
            }
            params[key] = value;
          });
        });
        return configurations;
      }
      /**
       * Decompress data. Concurrency limited.
       *
       * @param {Buffer} data Compressed data
       * @param {Boolean} fin Specifies whether or not this is the last fragment
       * @param {Function} callback Callback
       * @public
       */
      decompress(data, fin, callback) {
        zlibLimiter.add((done) => {
          this._decompress(data, fin, (err, result) => {
            done();
            callback(err, result);
          });
        });
      }
      /**
       * Compress data. Concurrency limited.
       *
       * @param {(Buffer|String)} data Data to compress
       * @param {Boolean} fin Specifies whether or not this is the last fragment
       * @param {Function} callback Callback
       * @public
       */
      compress(data, fin, callback) {
        zlibLimiter.add((done) => {
          this._compress(data, fin, (err, result) => {
            done();
            callback(err, result);
          });
        });
      }
      /**
       * Decompress data.
       *
       * @param {Buffer} data Compressed data
       * @param {Boolean} fin Specifies whether or not this is the last fragment
       * @param {Function} callback Callback
       * @private
       */
      _decompress(data, fin, callback) {
        const endpoint = this._isServer ? "client" : "server";
        if (!this._inflate) {
          const key = `${endpoint}_max_window_bits`;
          const windowBits = typeof this.params[key] !== "number" ? zlib.Z_DEFAULT_WINDOWBITS : this.params[key];
          this._inflate = zlib.createInflateRaw({
            ...this._options.zlibInflateOptions,
            windowBits
          });
          this._inflate[kPerMessageDeflate] = this;
          this._inflate[kTotalLength] = 0;
          this._inflate[kBuffers] = [];
          this._inflate.on("error", inflateOnError);
          this._inflate.on("data", inflateOnData);
        }
        this._inflate[kCallback] = callback;
        this._inflate.write(data);
        if (fin) this._inflate.write(TRAILER);
        this._inflate.flush(() => {
          const err = this._inflate[kError];
          if (err) {
            this._inflate.close();
            this._inflate = null;
            callback(err);
            return;
          }
          const data2 = bufferUtil.concat(
            this._inflate[kBuffers],
            this._inflate[kTotalLength]
          );
          if (this._inflate._readableState.endEmitted) {
            this._inflate.close();
            this._inflate = null;
          } else {
            this._inflate[kTotalLength] = 0;
            this._inflate[kBuffers] = [];
            if (fin && this.params[`${endpoint}_no_context_takeover`]) {
              this._inflate.reset();
            }
          }
          callback(null, data2);
        });
      }
      /**
       * Compress data.
       *
       * @param {(Buffer|String)} data Data to compress
       * @param {Boolean} fin Specifies whether or not this is the last fragment
       * @param {Function} callback Callback
       * @private
       */
      _compress(data, fin, callback) {
        const endpoint = this._isServer ? "server" : "client";
        if (!this._deflate) {
          const key = `${endpoint}_max_window_bits`;
          const windowBits = typeof this.params[key] !== "number" ? zlib.Z_DEFAULT_WINDOWBITS : this.params[key];
          this._deflate = zlib.createDeflateRaw({
            ...this._options.zlibDeflateOptions,
            windowBits
          });
          this._deflate[kTotalLength] = 0;
          this._deflate[kBuffers] = [];
          this._deflate.on("data", deflateOnData);
        }
        this._deflate[kCallback] = callback;
        this._deflate.write(data);
        this._deflate.flush(zlib.Z_SYNC_FLUSH, () => {
          if (!this._deflate) {
            return;
          }
          let data2 = bufferUtil.concat(
            this._deflate[kBuffers],
            this._deflate[kTotalLength]
          );
          if (fin) {
            data2 = new FastBuffer(data2.buffer, data2.byteOffset, data2.length - 4);
          }
          this._deflate[kCallback] = null;
          this._deflate[kTotalLength] = 0;
          this._deflate[kBuffers] = [];
          if (fin && this.params[`${endpoint}_no_context_takeover`]) {
            this._deflate.reset();
          }
          callback(null, data2);
        });
      }
    };
    module2.exports = PerMessageDeflate;
    function deflateOnData(chunk) {
      this[kBuffers].push(chunk);
      this[kTotalLength] += chunk.length;
    }
    function inflateOnData(chunk) {
      this[kTotalLength] += chunk.length;
      if (this[kPerMessageDeflate]._maxPayload < 1 || this[kTotalLength] <= this[kPerMessageDeflate]._maxPayload) {
        this[kBuffers].push(chunk);
        return;
      }
      this[kError] = new RangeError("Max payload size exceeded");
      this[kError].code = "WS_ERR_UNSUPPORTED_MESSAGE_LENGTH";
      this[kError][kStatusCode] = 1009;
      this.removeListener("data", inflateOnData);
      this.reset();
    }
    function inflateOnError(err) {
      this[kPerMessageDeflate]._inflate = null;
      if (this[kError]) {
        this[kCallback](this[kError]);
        return;
      }
      err[kStatusCode] = 1007;
      this[kCallback](err);
    }
  }
});

// node_modules/ws/lib/validation.js
var require_validation = __commonJS({
  "node_modules/ws/lib/validation.js"(exports2, module2) {
    "use strict";
    var { isUtf8 } = require("buffer");
    var { hasBlob } = require_constants();
    var tokenChars = [
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      // 0 - 15
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      // 16 - 31
      0,
      1,
      0,
      1,
      1,
      1,
      1,
      1,
      0,
      0,
      1,
      1,
      0,
      1,
      1,
      0,
      // 32 - 47
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      0,
      0,
      0,
      0,
      0,
      0,
      // 48 - 63
      0,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      // 64 - 79
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      0,
      0,
      0,
      1,
      1,
      // 80 - 95
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      // 96 - 111
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      1,
      0,
      1,
      0,
      1,
      0
      // 112 - 127
    ];
    function isValidStatusCode(code) {
      return code >= 1e3 && code <= 1014 && code !== 1004 && code !== 1005 && code !== 1006 || code >= 3e3 && code <= 4999;
    }
    function _isValidUTF8(buf) {
      const len = buf.length;
      let i = 0;
      while (i < len) {
        if ((buf[i] & 128) === 0) {
          i++;
        } else if ((buf[i] & 224) === 192) {
          if (i + 1 === len || (buf[i + 1] & 192) !== 128 || (buf[i] & 254) === 192) {
            return false;
          }
          i += 2;
        } else if ((buf[i] & 240) === 224) {
          if (i + 2 >= len || (buf[i + 1] & 192) !== 128 || (buf[i + 2] & 192) !== 128 || buf[i] === 224 && (buf[i + 1] & 224) === 128 || // Overlong
          buf[i] === 237 && (buf[i + 1] & 224) === 160) {
            return false;
          }
          i += 3;
        } else if ((buf[i] & 248) === 240) {
          if (i + 3 >= len || (buf[i + 1] & 192) !== 128 || (buf[i + 2] & 192) !== 128 || (buf[i + 3] & 192) !== 128 || buf[i] === 240 && (buf[i + 1] & 240) === 128 || // Overlong
          buf[i] === 244 && buf[i + 1] > 143 || buf[i] > 244) {
            return false;
          }
          i += 4;
        } else {
          return false;
        }
      }
      return true;
    }
    function isBlob(value) {
      return hasBlob && typeof value === "object" && typeof value.arrayBuffer === "function" && typeof value.type === "string" && typeof value.stream === "function" && (value[Symbol.toStringTag] === "Blob" || value[Symbol.toStringTag] === "File");
    }
    module2.exports = {
      isBlob,
      isValidStatusCode,
      isValidUTF8: _isValidUTF8,
      tokenChars
    };
    if (isUtf8) {
      module2.exports.isValidUTF8 = function(buf) {
        return buf.length < 24 ? _isValidUTF8(buf) : isUtf8(buf);
      };
    } else if (!process.env.WS_NO_UTF_8_VALIDATE) {
      try {
        const isValidUTF8 = require("utf-8-validate");
        module2.exports.isValidUTF8 = function(buf) {
          return buf.length < 32 ? _isValidUTF8(buf) : isValidUTF8(buf);
        };
      } catch (e) {
      }
    }
  }
});

// node_modules/ws/lib/receiver.js
var require_receiver = __commonJS({
  "node_modules/ws/lib/receiver.js"(exports2, module2) {
    "use strict";
    var { Writable } = require("stream");
    var PerMessageDeflate = require_permessage_deflate();
    var {
      BINARY_TYPES,
      EMPTY_BUFFER,
      kStatusCode,
      kWebSocket
    } = require_constants();
    var { concat, toArrayBuffer, unmask } = require_buffer_util();
    var { isValidStatusCode, isValidUTF8 } = require_validation();
    var FastBuffer = Buffer[Symbol.species];
    var GET_INFO = 0;
    var GET_PAYLOAD_LENGTH_16 = 1;
    var GET_PAYLOAD_LENGTH_64 = 2;
    var GET_MASK = 3;
    var GET_DATA = 4;
    var INFLATING = 5;
    var DEFER_EVENT = 6;
    var Receiver = class extends Writable {
      /**
       * Creates a Receiver instance.
       *
       * @param {Object} [options] Options object
       * @param {Boolean} [options.allowSynchronousEvents=true] Specifies whether
       *     any of the `'message'`, `'ping'`, and `'pong'` events can be emitted
       *     multiple times in the same tick
       * @param {String} [options.binaryType=nodebuffer] The type for binary data
       * @param {Object} [options.extensions] An object containing the negotiated
       *     extensions
       * @param {Boolean} [options.isServer=false] Specifies whether to operate in
       *     client or server mode
       * @param {Number} [options.maxBufferedChunks=0] The maximum number of
       *     buffered data chunks
       * @param {Number} [options.maxFragments=0] The maximum number of message
       *     fragments
       * @param {Number} [options.maxPayload=0] The maximum allowed message length
       * @param {Boolean} [options.skipUTF8Validation=false] Specifies whether or
       *     not to skip UTF-8 validation for text and close messages
       */
      constructor(options = {}) {
        super();
        this._allowSynchronousEvents = options.allowSynchronousEvents !== void 0 ? options.allowSynchronousEvents : true;
        this._binaryType = options.binaryType || BINARY_TYPES[0];
        this._extensions = options.extensions || {};
        this._isServer = !!options.isServer;
        this._maxBufferedChunks = options.maxBufferedChunks | 0;
        this._maxFragments = options.maxFragments | 0;
        this._maxPayload = options.maxPayload | 0;
        this._skipUTF8Validation = !!options.skipUTF8Validation;
        this[kWebSocket] = void 0;
        this._bufferedBytes = 0;
        this._buffers = [];
        this._compressed = false;
        this._payloadLength = 0;
        this._mask = void 0;
        this._fragmented = 0;
        this._masked = false;
        this._fin = false;
        this._opcode = 0;
        this._totalPayloadLength = 0;
        this._messageLength = 0;
        this._numFragments = 0;
        this._fragments = [];
        this._errored = false;
        this._loop = false;
        this._state = GET_INFO;
      }
      /**
       * Implements `Writable.prototype._write()`.
       *
       * @param {Buffer} chunk The chunk of data to write
       * @param {String} encoding The character encoding of `chunk`
       * @param {Function} cb Callback
       * @private
       */
      _write(chunk, encoding, cb) {
        if (this._opcode === 8 && this._state == GET_INFO) return cb();
        if (this._maxBufferedChunks > 0 && this._buffers.length >= this._maxBufferedChunks) {
          cb(
            this.createError(
              RangeError,
              "Too many buffered chunks",
              false,
              1008,
              "WS_ERR_TOO_MANY_BUFFERED_PARTS"
            )
          );
          return;
        }
        this._bufferedBytes += chunk.length;
        this._buffers.push(chunk);
        this.startLoop(cb);
      }
      /**
       * Consumes `n` bytes from the buffered data.
       *
       * @param {Number} n The number of bytes to consume
       * @return {Buffer} The consumed bytes
       * @private
       */
      consume(n) {
        this._bufferedBytes -= n;
        if (n === this._buffers[0].length) return this._buffers.shift();
        if (n < this._buffers[0].length) {
          const buf = this._buffers[0];
          this._buffers[0] = new FastBuffer(
            buf.buffer,
            buf.byteOffset + n,
            buf.length - n
          );
          return new FastBuffer(buf.buffer, buf.byteOffset, n);
        }
        const dst = Buffer.allocUnsafe(n);
        do {
          const buf = this._buffers[0];
          const offset = dst.length - n;
          if (n >= buf.length) {
            dst.set(this._buffers.shift(), offset);
          } else {
            dst.set(new Uint8Array(buf.buffer, buf.byteOffset, n), offset);
            this._buffers[0] = new FastBuffer(
              buf.buffer,
              buf.byteOffset + n,
              buf.length - n
            );
          }
          n -= buf.length;
        } while (n > 0);
        return dst;
      }
      /**
       * Starts the parsing loop.
       *
       * @param {Function} cb Callback
       * @private
       */
      startLoop(cb) {
        this._loop = true;
        do {
          switch (this._state) {
            case GET_INFO:
              this.getInfo(cb);
              break;
            case GET_PAYLOAD_LENGTH_16:
              this.getPayloadLength16(cb);
              break;
            case GET_PAYLOAD_LENGTH_64:
              this.getPayloadLength64(cb);
              break;
            case GET_MASK:
              this.getMask();
              break;
            case GET_DATA:
              this.getData(cb);
              break;
            case INFLATING:
            case DEFER_EVENT:
              this._loop = false;
              return;
          }
        } while (this._loop);
        if (!this._errored) cb();
      }
      /**
       * Reads the first two bytes of a frame.
       *
       * @param {Function} cb Callback
       * @private
       */
      getInfo(cb) {
        if (this._bufferedBytes < 2) {
          this._loop = false;
          return;
        }
        const buf = this.consume(2);
        if ((buf[0] & 48) !== 0) {
          const error = this.createError(
            RangeError,
            "RSV2 and RSV3 must be clear",
            true,
            1002,
            "WS_ERR_UNEXPECTED_RSV_2_3"
          );
          cb(error);
          return;
        }
        const compressed = (buf[0] & 64) === 64;
        if (compressed && !this._extensions[PerMessageDeflate.extensionName]) {
          const error = this.createError(
            RangeError,
            "RSV1 must be clear",
            true,
            1002,
            "WS_ERR_UNEXPECTED_RSV_1"
          );
          cb(error);
          return;
        }
        this._fin = (buf[0] & 128) === 128;
        this._opcode = buf[0] & 15;
        this._payloadLength = buf[1] & 127;
        if (this._opcode === 0) {
          if (compressed) {
            const error = this.createError(
              RangeError,
              "RSV1 must be clear",
              true,
              1002,
              "WS_ERR_UNEXPECTED_RSV_1"
            );
            cb(error);
            return;
          }
          if (!this._fragmented) {
            const error = this.createError(
              RangeError,
              "invalid opcode 0",
              true,
              1002,
              "WS_ERR_INVALID_OPCODE"
            );
            cb(error);
            return;
          }
          this._opcode = this._fragmented;
        } else if (this._opcode === 1 || this._opcode === 2) {
          if (this._fragmented) {
            const error = this.createError(
              RangeError,
              `invalid opcode ${this._opcode}`,
              true,
              1002,
              "WS_ERR_INVALID_OPCODE"
            );
            cb(error);
            return;
          }
          this._compressed = compressed;
        } else if (this._opcode > 7 && this._opcode < 11) {
          if (!this._fin) {
            const error = this.createError(
              RangeError,
              "FIN must be set",
              true,
              1002,
              "WS_ERR_EXPECTED_FIN"
            );
            cb(error);
            return;
          }
          if (compressed) {
            const error = this.createError(
              RangeError,
              "RSV1 must be clear",
              true,
              1002,
              "WS_ERR_UNEXPECTED_RSV_1"
            );
            cb(error);
            return;
          }
          if (this._payloadLength > 125 || this._opcode === 8 && this._payloadLength === 1) {
            const error = this.createError(
              RangeError,
              `invalid payload length ${this._payloadLength}`,
              true,
              1002,
              "WS_ERR_INVALID_CONTROL_PAYLOAD_LENGTH"
            );
            cb(error);
            return;
          }
        } else {
          const error = this.createError(
            RangeError,
            `invalid opcode ${this._opcode}`,
            true,
            1002,
            "WS_ERR_INVALID_OPCODE"
          );
          cb(error);
          return;
        }
        if (!this._fin && !this._fragmented) this._fragmented = this._opcode;
        this._masked = (buf[1] & 128) === 128;
        if (this._isServer) {
          if (!this._masked) {
            const error = this.createError(
              RangeError,
              "MASK must be set",
              true,
              1002,
              "WS_ERR_EXPECTED_MASK"
            );
            cb(error);
            return;
          }
        } else if (this._masked) {
          const error = this.createError(
            RangeError,
            "MASK must be clear",
            true,
            1002,
            "WS_ERR_UNEXPECTED_MASK"
          );
          cb(error);
          return;
        }
        if (this._payloadLength === 126) this._state = GET_PAYLOAD_LENGTH_16;
        else if (this._payloadLength === 127) this._state = GET_PAYLOAD_LENGTH_64;
        else this.haveLength(cb);
      }
      /**
       * Gets extended payload length (7+16).
       *
       * @param {Function} cb Callback
       * @private
       */
      getPayloadLength16(cb) {
        if (this._bufferedBytes < 2) {
          this._loop = false;
          return;
        }
        this._payloadLength = this.consume(2).readUInt16BE(0);
        this.haveLength(cb);
      }
      /**
       * Gets extended payload length (7+64).
       *
       * @param {Function} cb Callback
       * @private
       */
      getPayloadLength64(cb) {
        if (this._bufferedBytes < 8) {
          this._loop = false;
          return;
        }
        const buf = this.consume(8);
        const num = buf.readUInt32BE(0);
        if (num > Math.pow(2, 53 - 32) - 1) {
          const error = this.createError(
            RangeError,
            "Unsupported WebSocket frame: payload length > 2^53 - 1",
            false,
            1009,
            "WS_ERR_UNSUPPORTED_DATA_PAYLOAD_LENGTH"
          );
          cb(error);
          return;
        }
        this._payloadLength = num * Math.pow(2, 32) + buf.readUInt32BE(4);
        this.haveLength(cb);
      }
      /**
       * Payload length has been read.
       *
       * @param {Function} cb Callback
       * @private
       */
      haveLength(cb) {
        if (this._payloadLength && this._opcode < 8) {
          this._totalPayloadLength += this._payloadLength;
          if (this._totalPayloadLength > this._maxPayload && this._maxPayload > 0) {
            const error = this.createError(
              RangeError,
              "Max payload size exceeded",
              false,
              1009,
              "WS_ERR_UNSUPPORTED_MESSAGE_LENGTH"
            );
            cb(error);
            return;
          }
        }
        if (this._masked) this._state = GET_MASK;
        else this._state = GET_DATA;
      }
      /**
       * Reads mask bytes.
       *
       * @private
       */
      getMask() {
        if (this._bufferedBytes < 4) {
          this._loop = false;
          return;
        }
        this._mask = this.consume(4);
        this._state = GET_DATA;
      }
      /**
       * Reads data bytes.
       *
       * @param {Function} cb Callback
       * @private
       */
      getData(cb) {
        let data = EMPTY_BUFFER;
        if (this._payloadLength) {
          if (this._bufferedBytes < this._payloadLength) {
            this._loop = false;
            return;
          }
          data = this.consume(this._payloadLength);
          if (this._masked && (this._mask[0] | this._mask[1] | this._mask[2] | this._mask[3]) !== 0) {
            unmask(data, this._mask);
          }
        }
        if (this._opcode > 7) {
          this.controlMessage(data, cb);
          return;
        }
        if (this._maxFragments > 0 && ++this._numFragments > this._maxFragments) {
          const error = this.createError(
            RangeError,
            "Too many message fragments",
            false,
            1008,
            "WS_ERR_TOO_MANY_BUFFERED_PARTS"
          );
          cb(error);
          return;
        }
        if (this._compressed) {
          this._state = INFLATING;
          this.decompress(data, cb);
          return;
        }
        if (data.length) {
          this._messageLength = this._totalPayloadLength;
          this._fragments.push(data);
        }
        this.dataMessage(cb);
      }
      /**
       * Decompresses data.
       *
       * @param {Buffer} data Compressed data
       * @param {Function} cb Callback
       * @private
       */
      decompress(data, cb) {
        const perMessageDeflate = this._extensions[PerMessageDeflate.extensionName];
        perMessageDeflate.decompress(data, this._fin, (err, buf) => {
          if (err) return cb(err);
          if (buf.length) {
            this._messageLength += buf.length;
            if (this._messageLength > this._maxPayload && this._maxPayload > 0) {
              const error = this.createError(
                RangeError,
                "Max payload size exceeded",
                false,
                1009,
                "WS_ERR_UNSUPPORTED_MESSAGE_LENGTH"
              );
              cb(error);
              return;
            }
            this._fragments.push(buf);
          }
          this.dataMessage(cb);
          if (this._state === GET_INFO) this.startLoop(cb);
        });
      }
      /**
       * Handles a data message.
       *
       * @param {Function} cb Callback
       * @private
       */
      dataMessage(cb) {
        if (!this._fin) {
          this._state = GET_INFO;
          return;
        }
        const messageLength = this._messageLength;
        const fragments = this._fragments;
        this._totalPayloadLength = 0;
        this._messageLength = 0;
        this._fragmented = 0;
        this._numFragments = 0;
        this._fragments = [];
        if (this._opcode === 2) {
          let data;
          if (this._binaryType === "nodebuffer") {
            data = concat(fragments, messageLength);
          } else if (this._binaryType === "arraybuffer") {
            data = toArrayBuffer(concat(fragments, messageLength));
          } else if (this._binaryType === "blob") {
            data = new Blob(fragments);
          } else {
            data = fragments;
          }
          if (this._allowSynchronousEvents) {
            this.emit("message", data, true);
            this._state = GET_INFO;
          } else {
            this._state = DEFER_EVENT;
            setImmediate(() => {
              this.emit("message", data, true);
              this._state = GET_INFO;
              this.startLoop(cb);
            });
          }
        } else {
          const buf = concat(fragments, messageLength);
          if (!this._skipUTF8Validation && !isValidUTF8(buf)) {
            const error = this.createError(
              Error,
              "invalid UTF-8 sequence",
              true,
              1007,
              "WS_ERR_INVALID_UTF8"
            );
            cb(error);
            return;
          }
          if (this._state === INFLATING || this._allowSynchronousEvents) {
            this.emit("message", buf, false);
            this._state = GET_INFO;
          } else {
            this._state = DEFER_EVENT;
            setImmediate(() => {
              this.emit("message", buf, false);
              this._state = GET_INFO;
              this.startLoop(cb);
            });
          }
        }
      }
      /**
       * Handles a control message.
       *
       * @param {Buffer} data Data to handle
       * @return {(Error|RangeError|undefined)} A possible error
       * @private
       */
      controlMessage(data, cb) {
        if (this._opcode === 8) {
          if (data.length === 0) {
            this._loop = false;
            this.emit("conclude", 1005, EMPTY_BUFFER);
            this.end();
          } else {
            const code = data.readUInt16BE(0);
            if (!isValidStatusCode(code)) {
              const error = this.createError(
                RangeError,
                `invalid status code ${code}`,
                true,
                1002,
                "WS_ERR_INVALID_CLOSE_CODE"
              );
              cb(error);
              return;
            }
            const buf = new FastBuffer(
              data.buffer,
              data.byteOffset + 2,
              data.length - 2
            );
            if (!this._skipUTF8Validation && !isValidUTF8(buf)) {
              const error = this.createError(
                Error,
                "invalid UTF-8 sequence",
                true,
                1007,
                "WS_ERR_INVALID_UTF8"
              );
              cb(error);
              return;
            }
            this._loop = false;
            this.emit("conclude", code, buf);
            this.end();
          }
          this._state = GET_INFO;
          return;
        }
        if (this._allowSynchronousEvents) {
          this.emit(this._opcode === 9 ? "ping" : "pong", data);
          this._state = GET_INFO;
        } else {
          this._state = DEFER_EVENT;
          setImmediate(() => {
            this.emit(this._opcode === 9 ? "ping" : "pong", data);
            this._state = GET_INFO;
            this.startLoop(cb);
          });
        }
      }
      /**
       * Builds an error object.
       *
       * @param {function(new:Error|RangeError)} ErrorCtor The error constructor
       * @param {String} message The error message
       * @param {Boolean} prefix Specifies whether or not to add a default prefix to
       *     `message`
       * @param {Number} statusCode The status code
       * @param {String} errorCode The exposed error code
       * @return {(Error|RangeError)} The error
       * @private
       */
      createError(ErrorCtor, message, prefix, statusCode, errorCode) {
        this._loop = false;
        this._errored = true;
        const err = new ErrorCtor(
          prefix ? `Invalid WebSocket frame: ${message}` : message
        );
        Error.captureStackTrace(err, this.createError);
        err.code = errorCode;
        err[kStatusCode] = statusCode;
        return err;
      }
    };
    module2.exports = Receiver;
  }
});

// node_modules/ws/lib/sender.js
var require_sender = __commonJS({
  "node_modules/ws/lib/sender.js"(exports2, module2) {
    "use strict";
    var { Duplex } = require("stream");
    var { randomFillSync } = require("crypto");
    var {
      types: { isUint8Array }
    } = require("util");
    var PerMessageDeflate = require_permessage_deflate();
    var { EMPTY_BUFFER, kWebSocket, NOOP } = require_constants();
    var { isBlob, isValidStatusCode } = require_validation();
    var { mask: applyMask, toBuffer } = require_buffer_util();
    var kByteLength = /* @__PURE__ */ Symbol("kByteLength");
    var maskBuffer = Buffer.alloc(4);
    var RANDOM_POOL_SIZE = 8 * 1024;
    var randomPool;
    var randomPoolPointer = RANDOM_POOL_SIZE;
    var DEFAULT = 0;
    var DEFLATING = 1;
    var GET_BLOB_DATA = 2;
    var Sender = class _Sender {
      /**
       * Creates a Sender instance.
       *
       * @param {Duplex} socket The connection socket
       * @param {Object} [extensions] An object containing the negotiated extensions
       * @param {Function} [generateMask] The function used to generate the masking
       *     key
       */
      constructor(socket, extensions, generateMask) {
        this._extensions = extensions || {};
        if (generateMask) {
          this._generateMask = generateMask;
          this._maskBuffer = Buffer.alloc(4);
        }
        this._socket = socket;
        this._firstFragment = true;
        this._compress = false;
        this._bufferedBytes = 0;
        this._queue = [];
        this._state = DEFAULT;
        this.onerror = NOOP;
        this[kWebSocket] = void 0;
      }
      /**
       * Frames a piece of data according to the HyBi WebSocket protocol.
       *
       * @param {(Buffer|String)} data The data to frame
       * @param {Object} options Options object
       * @param {Boolean} [options.fin=false] Specifies whether or not to set the
       *     FIN bit
       * @param {Function} [options.generateMask] The function used to generate the
       *     masking key
       * @param {Boolean} [options.mask=false] Specifies whether or not to mask
       *     `data`
       * @param {Buffer} [options.maskBuffer] The buffer used to store the masking
       *     key
       * @param {Number} options.opcode The opcode
       * @param {Boolean} [options.readOnly=false] Specifies whether `data` can be
       *     modified
       * @param {Boolean} [options.rsv1=false] Specifies whether or not to set the
       *     RSV1 bit
       * @return {(Buffer|String)[]} The framed data
       * @public
       */
      static frame(data, options) {
        let mask;
        let merge = false;
        let offset = 2;
        let skipMasking = false;
        if (options.mask) {
          mask = options.maskBuffer || maskBuffer;
          if (options.generateMask) {
            options.generateMask(mask);
          } else {
            if (randomPoolPointer === RANDOM_POOL_SIZE) {
              if (randomPool === void 0) {
                randomPool = Buffer.alloc(RANDOM_POOL_SIZE);
              }
              randomFillSync(randomPool, 0, RANDOM_POOL_SIZE);
              randomPoolPointer = 0;
            }
            mask[0] = randomPool[randomPoolPointer++];
            mask[1] = randomPool[randomPoolPointer++];
            mask[2] = randomPool[randomPoolPointer++];
            mask[3] = randomPool[randomPoolPointer++];
          }
          skipMasking = (mask[0] | mask[1] | mask[2] | mask[3]) === 0;
          offset = 6;
        }
        let dataLength;
        if (typeof data === "string") {
          if ((!options.mask || skipMasking) && options[kByteLength] !== void 0) {
            dataLength = options[kByteLength];
          } else {
            data = Buffer.from(data);
            dataLength = data.length;
          }
        } else {
          dataLength = data.length;
          merge = options.mask && options.readOnly && !skipMasking;
        }
        let payloadLength = dataLength;
        if (dataLength >= 65536) {
          offset += 8;
          payloadLength = 127;
        } else if (dataLength > 125) {
          offset += 2;
          payloadLength = 126;
        }
        const target = Buffer.allocUnsafe(merge ? dataLength + offset : offset);
        target[0] = options.fin ? options.opcode | 128 : options.opcode;
        if (options.rsv1) target[0] |= 64;
        target[1] = payloadLength;
        if (payloadLength === 126) {
          target.writeUInt16BE(dataLength, 2);
        } else if (payloadLength === 127) {
          target[2] = target[3] = 0;
          target.writeUIntBE(dataLength, 4, 6);
        }
        if (!options.mask) return [target, data];
        target[1] |= 128;
        target[offset - 4] = mask[0];
        target[offset - 3] = mask[1];
        target[offset - 2] = mask[2];
        target[offset - 1] = mask[3];
        if (skipMasking) return [target, data];
        if (merge) {
          applyMask(data, mask, target, offset, dataLength);
          return [target];
        }
        applyMask(data, mask, data, 0, dataLength);
        return [target, data];
      }
      /**
       * Sends a close message to the other peer.
       *
       * @param {Number} [code] The status code component of the body
       * @param {(String|Buffer)} [data] The message component of the body
       * @param {Boolean} [mask=false] Specifies whether or not to mask the message
       * @param {Function} [cb] Callback
       * @public
       */
      close(code, data, mask, cb) {
        let buf;
        if (code === void 0) {
          buf = EMPTY_BUFFER;
        } else if (typeof code !== "number" || !isValidStatusCode(code)) {
          throw new TypeError("First argument must be a valid error code number");
        } else if (data === void 0 || !data.length) {
          buf = Buffer.allocUnsafe(2);
          buf.writeUInt16BE(code, 0);
        } else {
          const length = Buffer.byteLength(data);
          if (length > 123) {
            throw new RangeError("The message must not be greater than 123 bytes");
          }
          buf = Buffer.allocUnsafe(2 + length);
          buf.writeUInt16BE(code, 0);
          if (typeof data === "string") {
            buf.write(data, 2);
          } else if (isUint8Array(data)) {
            buf.set(data, 2);
          } else {
            throw new TypeError("Second argument must be a string or a Uint8Array");
          }
        }
        const options = {
          [kByteLength]: buf.length,
          fin: true,
          generateMask: this._generateMask,
          mask,
          maskBuffer: this._maskBuffer,
          opcode: 8,
          readOnly: false,
          rsv1: false
        };
        if (this._state !== DEFAULT) {
          this.enqueue([this.dispatch, buf, false, options, cb]);
        } else {
          this.sendFrame(_Sender.frame(buf, options), cb);
        }
      }
      /**
       * Sends a ping message to the other peer.
       *
       * @param {*} data The message to send
       * @param {Boolean} [mask=false] Specifies whether or not to mask `data`
       * @param {Function} [cb] Callback
       * @public
       */
      ping(data, mask, cb) {
        let byteLength;
        let readOnly;
        if (typeof data === "string") {
          byteLength = Buffer.byteLength(data);
          readOnly = false;
        } else if (isBlob(data)) {
          byteLength = data.size;
          readOnly = false;
        } else {
          data = toBuffer(data);
          byteLength = data.length;
          readOnly = toBuffer.readOnly;
        }
        if (byteLength > 125) {
          throw new RangeError("The data size must not be greater than 125 bytes");
        }
        const options = {
          [kByteLength]: byteLength,
          fin: true,
          generateMask: this._generateMask,
          mask,
          maskBuffer: this._maskBuffer,
          opcode: 9,
          readOnly,
          rsv1: false
        };
        if (isBlob(data)) {
          if (this._state !== DEFAULT) {
            this.enqueue([this.getBlobData, data, false, options, cb]);
          } else {
            this.getBlobData(data, false, options, cb);
          }
        } else if (this._state !== DEFAULT) {
          this.enqueue([this.dispatch, data, false, options, cb]);
        } else {
          this.sendFrame(_Sender.frame(data, options), cb);
        }
      }
      /**
       * Sends a pong message to the other peer.
       *
       * @param {*} data The message to send
       * @param {Boolean} [mask=false] Specifies whether or not to mask `data`
       * @param {Function} [cb] Callback
       * @public
       */
      pong(data, mask, cb) {
        let byteLength;
        let readOnly;
        if (typeof data === "string") {
          byteLength = Buffer.byteLength(data);
          readOnly = false;
        } else if (isBlob(data)) {
          byteLength = data.size;
          readOnly = false;
        } else {
          data = toBuffer(data);
          byteLength = data.length;
          readOnly = toBuffer.readOnly;
        }
        if (byteLength > 125) {
          throw new RangeError("The data size must not be greater than 125 bytes");
        }
        const options = {
          [kByteLength]: byteLength,
          fin: true,
          generateMask: this._generateMask,
          mask,
          maskBuffer: this._maskBuffer,
          opcode: 10,
          readOnly,
          rsv1: false
        };
        if (isBlob(data)) {
          if (this._state !== DEFAULT) {
            this.enqueue([this.getBlobData, data, false, options, cb]);
          } else {
            this.getBlobData(data, false, options, cb);
          }
        } else if (this._state !== DEFAULT) {
          this.enqueue([this.dispatch, data, false, options, cb]);
        } else {
          this.sendFrame(_Sender.frame(data, options), cb);
        }
      }
      /**
       * Sends a data message to the other peer.
       *
       * @param {*} data The message to send
       * @param {Object} options Options object
       * @param {Boolean} [options.binary=false] Specifies whether `data` is binary
       *     or text
       * @param {Boolean} [options.compress=false] Specifies whether or not to
       *     compress `data`
       * @param {Boolean} [options.fin=false] Specifies whether the fragment is the
       *     last one
       * @param {Boolean} [options.mask=false] Specifies whether or not to mask
       *     `data`
       * @param {Function} [cb] Callback
       * @public
       */
      send(data, options, cb) {
        const perMessageDeflate = this._extensions[PerMessageDeflate.extensionName];
        let opcode = options.binary ? 2 : 1;
        let rsv1 = options.compress;
        let byteLength;
        let readOnly;
        if (typeof data === "string") {
          byteLength = Buffer.byteLength(data);
          readOnly = false;
        } else if (isBlob(data)) {
          byteLength = data.size;
          readOnly = false;
        } else {
          data = toBuffer(data);
          byteLength = data.length;
          readOnly = toBuffer.readOnly;
        }
        if (this._firstFragment) {
          this._firstFragment = false;
          if (rsv1 && perMessageDeflate && perMessageDeflate.params[perMessageDeflate._isServer ? "server_no_context_takeover" : "client_no_context_takeover"]) {
            rsv1 = byteLength >= perMessageDeflate._threshold;
          }
          this._compress = rsv1;
        } else {
          rsv1 = false;
          opcode = 0;
        }
        if (options.fin) this._firstFragment = true;
        const opts = {
          [kByteLength]: byteLength,
          fin: options.fin,
          generateMask: this._generateMask,
          mask: options.mask,
          maskBuffer: this._maskBuffer,
          opcode,
          readOnly,
          rsv1
        };
        if (isBlob(data)) {
          if (this._state !== DEFAULT) {
            this.enqueue([this.getBlobData, data, this._compress, opts, cb]);
          } else {
            this.getBlobData(data, this._compress, opts, cb);
          }
        } else if (this._state !== DEFAULT) {
          this.enqueue([this.dispatch, data, this._compress, opts, cb]);
        } else {
          this.dispatch(data, this._compress, opts, cb);
        }
      }
      /**
       * Gets the contents of a blob as binary data.
       *
       * @param {Blob} blob The blob
       * @param {Boolean} [compress=false] Specifies whether or not to compress
       *     the data
       * @param {Object} options Options object
       * @param {Boolean} [options.fin=false] Specifies whether or not to set the
       *     FIN bit
       * @param {Function} [options.generateMask] The function used to generate the
       *     masking key
       * @param {Boolean} [options.mask=false] Specifies whether or not to mask
       *     `data`
       * @param {Buffer} [options.maskBuffer] The buffer used to store the masking
       *     key
       * @param {Number} options.opcode The opcode
       * @param {Boolean} [options.readOnly=false] Specifies whether `data` can be
       *     modified
       * @param {Boolean} [options.rsv1=false] Specifies whether or not to set the
       *     RSV1 bit
       * @param {Function} [cb] Callback
       * @private
       */
      getBlobData(blob, compress, options, cb) {
        this._bufferedBytes += options[kByteLength];
        this._state = GET_BLOB_DATA;
        blob.arrayBuffer().then((arrayBuffer) => {
          if (this._socket.destroyed) {
            const err = new Error(
              "The socket was closed while the blob was being read"
            );
            process.nextTick(callCallbacks, this, err, cb);
            return;
          }
          this._bufferedBytes -= options[kByteLength];
          const data = toBuffer(arrayBuffer);
          if (!compress) {
            this._state = DEFAULT;
            this.sendFrame(_Sender.frame(data, options), cb);
            this.dequeue();
          } else {
            this.dispatch(data, compress, options, cb);
          }
        }).catch((err) => {
          process.nextTick(onError, this, err, cb);
        });
      }
      /**
       * Dispatches a message.
       *
       * @param {(Buffer|String)} data The message to send
       * @param {Boolean} [compress=false] Specifies whether or not to compress
       *     `data`
       * @param {Object} options Options object
       * @param {Boolean} [options.fin=false] Specifies whether or not to set the
       *     FIN bit
       * @param {Function} [options.generateMask] The function used to generate the
       *     masking key
       * @param {Boolean} [options.mask=false] Specifies whether or not to mask
       *     `data`
       * @param {Buffer} [options.maskBuffer] The buffer used to store the masking
       *     key
       * @param {Number} options.opcode The opcode
       * @param {Boolean} [options.readOnly=false] Specifies whether `data` can be
       *     modified
       * @param {Boolean} [options.rsv1=false] Specifies whether or not to set the
       *     RSV1 bit
       * @param {Function} [cb] Callback
       * @private
       */
      dispatch(data, compress, options, cb) {
        if (!compress) {
          this.sendFrame(_Sender.frame(data, options), cb);
          return;
        }
        const perMessageDeflate = this._extensions[PerMessageDeflate.extensionName];
        this._bufferedBytes += options[kByteLength];
        this._state = DEFLATING;
        perMessageDeflate.compress(data, options.fin, (_, buf) => {
          if (this._socket.destroyed) {
            const err = new Error(
              "The socket was closed while data was being compressed"
            );
            callCallbacks(this, err, cb);
            return;
          }
          this._bufferedBytes -= options[kByteLength];
          this._state = DEFAULT;
          options.readOnly = false;
          this.sendFrame(_Sender.frame(buf, options), cb);
          this.dequeue();
        });
      }
      /**
       * Executes queued send operations.
       *
       * @private
       */
      dequeue() {
        while (this._state === DEFAULT && this._queue.length) {
          const params = this._queue.shift();
          this._bufferedBytes -= params[3][kByteLength];
          Reflect.apply(params[0], this, params.slice(1));
        }
      }
      /**
       * Enqueues a send operation.
       *
       * @param {Array} params Send operation parameters.
       * @private
       */
      enqueue(params) {
        this._bufferedBytes += params[3][kByteLength];
        this._queue.push(params);
      }
      /**
       * Sends a frame.
       *
       * @param {(Buffer | String)[]} list The frame to send
       * @param {Function} [cb] Callback
       * @private
       */
      sendFrame(list, cb) {
        if (list.length === 2) {
          this._socket.cork();
          this._socket.write(list[0]);
          this._socket.write(list[1], cb);
          this._socket.uncork();
        } else {
          this._socket.write(list[0], cb);
        }
      }
    };
    module2.exports = Sender;
    function callCallbacks(sender, err, cb) {
      if (typeof cb === "function") cb(err);
      for (let i = 0; i < sender._queue.length; i++) {
        const params = sender._queue[i];
        const callback = params[params.length - 1];
        if (typeof callback === "function") callback(err);
      }
    }
    function onError(sender, err, cb) {
      callCallbacks(sender, err, cb);
      sender.onerror(err);
    }
  }
});

// node_modules/ws/lib/event-target.js
var require_event_target = __commonJS({
  "node_modules/ws/lib/event-target.js"(exports2, module2) {
    "use strict";
    var { kForOnEventAttribute, kListener } = require_constants();
    var kCode = /* @__PURE__ */ Symbol("kCode");
    var kData = /* @__PURE__ */ Symbol("kData");
    var kError = /* @__PURE__ */ Symbol("kError");
    var kMessage = /* @__PURE__ */ Symbol("kMessage");
    var kReason = /* @__PURE__ */ Symbol("kReason");
    var kTarget = /* @__PURE__ */ Symbol("kTarget");
    var kType = /* @__PURE__ */ Symbol("kType");
    var kWasClean = /* @__PURE__ */ Symbol("kWasClean");
    var Event = class {
      /**
       * Create a new `Event`.
       *
       * @param {String} type The name of the event
       * @throws {TypeError} If the `type` argument is not specified
       */
      constructor(type) {
        this[kTarget] = null;
        this[kType] = type;
      }
      /**
       * @type {*}
       */
      get target() {
        return this[kTarget];
      }
      /**
       * @type {String}
       */
      get type() {
        return this[kType];
      }
    };
    Object.defineProperty(Event.prototype, "target", { enumerable: true });
    Object.defineProperty(Event.prototype, "type", { enumerable: true });
    var CloseEvent = class extends Event {
      /**
       * Create a new `CloseEvent`.
       *
       * @param {String} type The name of the event
       * @param {Object} [options] A dictionary object that allows for setting
       *     attributes via object members of the same name
       * @param {Number} [options.code=0] The status code explaining why the
       *     connection was closed
       * @param {String} [options.reason=''] A human-readable string explaining why
       *     the connection was closed
       * @param {Boolean} [options.wasClean=false] Indicates whether or not the
       *     connection was cleanly closed
       */
      constructor(type, options = {}) {
        super(type);
        this[kCode] = options.code === void 0 ? 0 : options.code;
        this[kReason] = options.reason === void 0 ? "" : options.reason;
        this[kWasClean] = options.wasClean === void 0 ? false : options.wasClean;
      }
      /**
       * @type {Number}
       */
      get code() {
        return this[kCode];
      }
      /**
       * @type {String}
       */
      get reason() {
        return this[kReason];
      }
      /**
       * @type {Boolean}
       */
      get wasClean() {
        return this[kWasClean];
      }
    };
    Object.defineProperty(CloseEvent.prototype, "code", { enumerable: true });
    Object.defineProperty(CloseEvent.prototype, "reason", { enumerable: true });
    Object.defineProperty(CloseEvent.prototype, "wasClean", { enumerable: true });
    var ErrorEvent = class extends Event {
      /**
       * Create a new `ErrorEvent`.
       *
       * @param {String} type The name of the event
       * @param {Object} [options] A dictionary object that allows for setting
       *     attributes via object members of the same name
       * @param {*} [options.error=null] The error that generated this event
       * @param {String} [options.message=''] The error message
       */
      constructor(type, options = {}) {
        super(type);
        this[kError] = options.error === void 0 ? null : options.error;
        this[kMessage] = options.message === void 0 ? "" : options.message;
      }
      /**
       * @type {*}
       */
      get error() {
        return this[kError];
      }
      /**
       * @type {String}
       */
      get message() {
        return this[kMessage];
      }
    };
    Object.defineProperty(ErrorEvent.prototype, "error", { enumerable: true });
    Object.defineProperty(ErrorEvent.prototype, "message", { enumerable: true });
    var MessageEvent = class extends Event {
      /**
       * Create a new `MessageEvent`.
       *
       * @param {String} type The name of the event
       * @param {Object} [options] A dictionary object that allows for setting
       *     attributes via object members of the same name
       * @param {*} [options.data=null] The message content
       */
      constructor(type, options = {}) {
        super(type);
        this[kData] = options.data === void 0 ? null : options.data;
      }
      /**
       * @type {*}
       */
      get data() {
        return this[kData];
      }
    };
    Object.defineProperty(MessageEvent.prototype, "data", { enumerable: true });
    var EventTarget = {
      /**
       * Register an event listener.
       *
       * @param {String} type A string representing the event type to listen for
       * @param {(Function|Object)} handler The listener to add
       * @param {Object} [options] An options object specifies characteristics about
       *     the event listener
       * @param {Boolean} [options.once=false] A `Boolean` indicating that the
       *     listener should be invoked at most once after being added. If `true`,
       *     the listener would be automatically removed when invoked.
       * @public
       */
      addEventListener(type, handler, options = {}) {
        for (const listener of this.listeners(type)) {
          if (!options[kForOnEventAttribute] && listener[kListener] === handler && !listener[kForOnEventAttribute]) {
            return;
          }
        }
        let wrapper;
        if (type === "message") {
          wrapper = function onMessage(data, isBinary) {
            const event = new MessageEvent("message", {
              data: isBinary ? data : data.toString()
            });
            event[kTarget] = this;
            callListener(handler, this, event);
          };
        } else if (type === "close") {
          wrapper = function onClose(code, message) {
            const event = new CloseEvent("close", {
              code,
              reason: message.toString(),
              wasClean: this._closeFrameReceived && this._closeFrameSent
            });
            event[kTarget] = this;
            callListener(handler, this, event);
          };
        } else if (type === "error") {
          wrapper = function onError(error) {
            const event = new ErrorEvent("error", {
              error,
              message: error.message
            });
            event[kTarget] = this;
            callListener(handler, this, event);
          };
        } else if (type === "open") {
          wrapper = function onOpen() {
            const event = new Event("open");
            event[kTarget] = this;
            callListener(handler, this, event);
          };
        } else {
          return;
        }
        wrapper[kForOnEventAttribute] = !!options[kForOnEventAttribute];
        wrapper[kListener] = handler;
        if (options.once) {
          this.once(type, wrapper);
        } else {
          this.on(type, wrapper);
        }
      },
      /**
       * Remove an event listener.
       *
       * @param {String} type A string representing the event type to remove
       * @param {(Function|Object)} handler The listener to remove
       * @public
       */
      removeEventListener(type, handler) {
        for (const listener of this.listeners(type)) {
          if (listener[kListener] === handler && !listener[kForOnEventAttribute]) {
            this.removeListener(type, listener);
            break;
          }
        }
      }
    };
    module2.exports = {
      CloseEvent,
      ErrorEvent,
      Event,
      EventTarget,
      MessageEvent
    };
    function callListener(listener, thisArg, event) {
      if (typeof listener === "object" && listener.handleEvent) {
        listener.handleEvent.call(listener, event);
      } else {
        listener.call(thisArg, event);
      }
    }
  }
});

// node_modules/ws/lib/extension.js
var require_extension = __commonJS({
  "node_modules/ws/lib/extension.js"(exports2, module2) {
    "use strict";
    var { tokenChars } = require_validation();
    function push(dest, name, elem) {
      if (dest[name] === void 0) dest[name] = [elem];
      else dest[name].push(elem);
    }
    function parse(header) {
      const offers = /* @__PURE__ */ Object.create(null);
      let params = /* @__PURE__ */ Object.create(null);
      let mustUnescape = false;
      let isEscaping = false;
      let inQuotes = false;
      let extensionName;
      let paramName;
      let start = -1;
      let code = -1;
      let end = -1;
      let i = 0;
      for (; i < header.length; i++) {
        code = header.charCodeAt(i);
        if (extensionName === void 0) {
          if (end === -1 && tokenChars[code] === 1) {
            if (start === -1) start = i;
          } else if (i !== 0 && (code === 32 || code === 9)) {
            if (end === -1 && start !== -1) end = i;
          } else if (code === 59 || code === 44) {
            if (start === -1) {
              throw new SyntaxError(`Unexpected character at index ${i}`);
            }
            if (end === -1) end = i;
            const name = header.slice(start, end);
            if (code === 44) {
              push(offers, name, params);
              params = /* @__PURE__ */ Object.create(null);
            } else {
              extensionName = name;
            }
            start = end = -1;
          } else {
            throw new SyntaxError(`Unexpected character at index ${i}`);
          }
        } else if (paramName === void 0) {
          if (end === -1 && tokenChars[code] === 1) {
            if (start === -1) start = i;
          } else if (code === 32 || code === 9) {
            if (end === -1 && start !== -1) end = i;
          } else if (code === 59 || code === 44) {
            if (start === -1) {
              throw new SyntaxError(`Unexpected character at index ${i}`);
            }
            if (end === -1) end = i;
            push(params, header.slice(start, end), true);
            if (code === 44) {
              push(offers, extensionName, params);
              params = /* @__PURE__ */ Object.create(null);
              extensionName = void 0;
            }
            start = end = -1;
          } else if (code === 61 && start !== -1 && end === -1) {
            paramName = header.slice(start, i);
            start = end = -1;
          } else {
            throw new SyntaxError(`Unexpected character at index ${i}`);
          }
        } else {
          if (isEscaping) {
            if (tokenChars[code] !== 1) {
              throw new SyntaxError(`Unexpected character at index ${i}`);
            }
            if (start === -1) start = i;
            else if (!mustUnescape) mustUnescape = true;
            isEscaping = false;
          } else if (inQuotes) {
            if (tokenChars[code] === 1) {
              if (start === -1) start = i;
            } else if (code === 34 && start !== -1) {
              inQuotes = false;
              end = i;
            } else if (code === 92) {
              isEscaping = true;
            } else {
              throw new SyntaxError(`Unexpected character at index ${i}`);
            }
          } else if (code === 34 && header.charCodeAt(i - 1) === 61) {
            inQuotes = true;
          } else if (end === -1 && tokenChars[code] === 1) {
            if (start === -1) start = i;
          } else if (start !== -1 && (code === 32 || code === 9)) {
            if (end === -1) end = i;
          } else if (code === 59 || code === 44) {
            if (start === -1) {
              throw new SyntaxError(`Unexpected character at index ${i}`);
            }
            if (end === -1) end = i;
            let value = header.slice(start, end);
            if (mustUnescape) {
              value = value.replace(/\\/g, "");
              mustUnescape = false;
            }
            push(params, paramName, value);
            if (code === 44) {
              push(offers, extensionName, params);
              params = /* @__PURE__ */ Object.create(null);
              extensionName = void 0;
            }
            paramName = void 0;
            start = end = -1;
          } else {
            throw new SyntaxError(`Unexpected character at index ${i}`);
          }
        }
      }
      if (start === -1 || inQuotes || code === 32 || code === 9) {
        throw new SyntaxError("Unexpected end of input");
      }
      if (end === -1) end = i;
      const token = header.slice(start, end);
      if (extensionName === void 0) {
        push(offers, token, params);
      } else {
        if (paramName === void 0) {
          push(params, token, true);
        } else if (mustUnescape) {
          push(params, paramName, token.replace(/\\/g, ""));
        } else {
          push(params, paramName, token);
        }
        push(offers, extensionName, params);
      }
      return offers;
    }
    function format(extensions) {
      return Object.keys(extensions).map((extension) => {
        let configurations = extensions[extension];
        if (!Array.isArray(configurations)) configurations = [configurations];
        return configurations.map((params) => {
          return [extension].concat(
            Object.keys(params).map((k) => {
              let values = params[k];
              if (!Array.isArray(values)) values = [values];
              return values.map((v) => v === true ? k : `${k}=${v}`).join("; ");
            })
          ).join("; ");
        }).join(", ");
      }).join(", ");
    }
    module2.exports = { format, parse };
  }
});

// node_modules/ws/lib/websocket.js
var require_websocket = __commonJS({
  "node_modules/ws/lib/websocket.js"(exports2, module2) {
    "use strict";
    var EventEmitter = require("events");
    var https = require("https");
    var http2 = require("http");
    var net = require("net");
    var tls = require("tls");
    var { randomBytes, createHash } = require("crypto");
    var { Duplex, Readable } = require("stream");
    var { URL: URL2 } = require("url");
    var PerMessageDeflate = require_permessage_deflate();
    var Receiver = require_receiver();
    var Sender = require_sender();
    var { isBlob } = require_validation();
    var {
      BINARY_TYPES,
      CLOSE_TIMEOUT,
      EMPTY_BUFFER,
      GUID,
      kForOnEventAttribute,
      kListener,
      kStatusCode,
      kWebSocket,
      NOOP
    } = require_constants();
    var {
      EventTarget: { addEventListener, removeEventListener }
    } = require_event_target();
    var { format, parse } = require_extension();
    var { toBuffer } = require_buffer_util();
    var kAborted = /* @__PURE__ */ Symbol("kAborted");
    var protocolVersions = [8, 13];
    var readyStates = ["CONNECTING", "OPEN", "CLOSING", "CLOSED"];
    var subprotocolRegex = /^[!#$%&'*+\-.0-9A-Z^_`|a-z~]+$/;
    var WebSocket = class _WebSocket extends EventEmitter {
      /**
       * Create a new `WebSocket`.
       *
       * @param {(String|URL)} address The URL to which to connect
       * @param {(String|String[])} [protocols] The subprotocols
       * @param {Object} [options] Connection options
       */
      constructor(address, protocols, options) {
        super();
        this._binaryType = BINARY_TYPES[0];
        this._closeCode = 1006;
        this._closeFrameReceived = false;
        this._closeFrameSent = false;
        this._closeMessage = EMPTY_BUFFER;
        this._closeTimer = null;
        this._errorEmitted = false;
        this._extensions = {};
        this._paused = false;
        this._protocol = "";
        this._readyState = _WebSocket.CONNECTING;
        this._receiver = null;
        this._sender = null;
        this._socket = null;
        if (address !== null) {
          this._bufferedAmount = 0;
          this._isServer = false;
          this._redirects = 0;
          if (protocols === void 0) {
            protocols = [];
          } else if (!Array.isArray(protocols)) {
            if (typeof protocols === "object" && protocols !== null) {
              options = protocols;
              protocols = [];
            } else {
              protocols = [protocols];
            }
          }
          initAsClient(this, address, protocols, options);
        } else {
          this._autoPong = options.autoPong;
          this._closeTimeout = options.closeTimeout;
          this._isServer = true;
        }
      }
      /**
       * For historical reasons, the custom "nodebuffer" type is used by the default
       * instead of "blob".
       *
       * @type {String}
       */
      get binaryType() {
        return this._binaryType;
      }
      set binaryType(type) {
        if (!BINARY_TYPES.includes(type)) return;
        this._binaryType = type;
        if (this._receiver) this._receiver._binaryType = type;
      }
      /**
       * @type {Number}
       */
      get bufferedAmount() {
        if (!this._socket) return this._bufferedAmount;
        return this._socket._writableState.length + this._sender._bufferedBytes;
      }
      /**
       * @type {String}
       */
      get extensions() {
        return Object.keys(this._extensions).join();
      }
      /**
       * @type {Boolean}
       */
      get isPaused() {
        return this._paused;
      }
      /**
       * @type {Function}
       */
      /* istanbul ignore next */
      get onclose() {
        return null;
      }
      /**
       * @type {Function}
       */
      /* istanbul ignore next */
      get onerror() {
        return null;
      }
      /**
       * @type {Function}
       */
      /* istanbul ignore next */
      get onopen() {
        return null;
      }
      /**
       * @type {Function}
       */
      /* istanbul ignore next */
      get onmessage() {
        return null;
      }
      /**
       * @type {String}
       */
      get protocol() {
        return this._protocol;
      }
      /**
       * @type {Number}
       */
      get readyState() {
        return this._readyState;
      }
      /**
       * @type {String}
       */
      get url() {
        return this._url;
      }
      /**
       * Set up the socket and the internal resources.
       *
       * @param {Duplex} socket The network socket between the server and client
       * @param {Buffer} head The first packet of the upgraded stream
       * @param {Object} options Options object
       * @param {Boolean} [options.allowSynchronousEvents=false] Specifies whether
       *     any of the `'message'`, `'ping'`, and `'pong'` events can be emitted
       *     multiple times in the same tick
       * @param {Function} [options.generateMask] The function used to generate the
       *     masking key
       * @param {Number} [options.maxBufferedChunks=0] The maximum number of
       *     buffered data chunks
       * @param {Number} [options.maxFragments=0] The maximum number of message
       *     fragments
       * @param {Number} [options.maxPayload=0] The maximum allowed message size
       * @param {Boolean} [options.skipUTF8Validation=false] Specifies whether or
       *     not to skip UTF-8 validation for text and close messages
       * @private
       */
      setSocket(socket, head, options) {
        const receiver = new Receiver({
          allowSynchronousEvents: options.allowSynchronousEvents,
          binaryType: this.binaryType,
          extensions: this._extensions,
          isServer: this._isServer,
          maxBufferedChunks: options.maxBufferedChunks,
          maxFragments: options.maxFragments,
          maxPayload: options.maxPayload,
          skipUTF8Validation: options.skipUTF8Validation
        });
        const sender = new Sender(socket, this._extensions, options.generateMask);
        this._receiver = receiver;
        this._sender = sender;
        this._socket = socket;
        receiver[kWebSocket] = this;
        sender[kWebSocket] = this;
        socket[kWebSocket] = this;
        receiver.on("conclude", receiverOnConclude);
        receiver.on("drain", receiverOnDrain);
        receiver.on("error", receiverOnError);
        receiver.on("message", receiverOnMessage);
        receiver.on("ping", receiverOnPing);
        receiver.on("pong", receiverOnPong);
        sender.onerror = senderOnError;
        if (socket.setTimeout) socket.setTimeout(0);
        if (socket.setNoDelay) socket.setNoDelay();
        if (head.length > 0) socket.unshift(head);
        socket.on("close", socketOnClose);
        socket.on("data", socketOnData);
        socket.on("end", socketOnEnd);
        socket.on("error", socketOnError);
        this._readyState = _WebSocket.OPEN;
        this.emit("open");
      }
      /**
       * Emit the `'close'` event.
       *
       * @private
       */
      emitClose() {
        if (!this._socket) {
          this._readyState = _WebSocket.CLOSED;
          this.emit("close", this._closeCode, this._closeMessage);
          return;
        }
        if (this._extensions[PerMessageDeflate.extensionName]) {
          this._extensions[PerMessageDeflate.extensionName].cleanup();
        }
        this._receiver.removeAllListeners();
        this._readyState = _WebSocket.CLOSED;
        this.emit("close", this._closeCode, this._closeMessage);
      }
      /**
       * Start a closing handshake.
       *
       *          +----------+   +-----------+   +----------+
       *     - - -|ws.close()|-->|close frame|-->|ws.close()|- - -
       *    |     +----------+   +-----------+   +----------+     |
       *          +----------+   +-----------+         |
       * CLOSING  |ws.close()|<--|close frame|<--+-----+       CLOSING
       *          +----------+   +-----------+   |
       *    |           |                        |   +---+        |
       *                +------------------------+-->|fin| - - - -
       *    |         +---+                      |   +---+
       *     - - - - -|fin|<---------------------+
       *              +---+
       *
       * @param {Number} [code] Status code explaining why the connection is closing
       * @param {(String|Buffer)} [data] The reason why the connection is
       *     closing
       * @public
       */
      close(code, data) {
        if (this.readyState === _WebSocket.CLOSED) return;
        if (this.readyState === _WebSocket.CONNECTING) {
          const msg = "WebSocket was closed before the connection was established";
          abortHandshake(this, this._req, msg);
          return;
        }
        if (this.readyState === _WebSocket.CLOSING) {
          if (this._closeFrameSent && (this._closeFrameReceived || this._receiver._writableState.errorEmitted)) {
            this._socket.end();
          }
          return;
        }
        this._readyState = _WebSocket.CLOSING;
        this._sender.close(code, data, !this._isServer, (err) => {
          if (err) return;
          this._closeFrameSent = true;
          if (this._closeFrameReceived || this._receiver._writableState.errorEmitted) {
            this._socket.end();
          }
        });
        setCloseTimer(this);
      }
      /**
       * Pause the socket.
       *
       * @public
       */
      pause() {
        if (this.readyState === _WebSocket.CONNECTING || this.readyState === _WebSocket.CLOSED) {
          return;
        }
        this._paused = true;
        this._socket.pause();
      }
      /**
       * Send a ping.
       *
       * @param {*} [data] The data to send
       * @param {Boolean} [mask] Indicates whether or not to mask `data`
       * @param {Function} [cb] Callback which is executed when the ping is sent
       * @public
       */
      ping(data, mask, cb) {
        if (this.readyState === _WebSocket.CONNECTING) {
          throw new Error("WebSocket is not open: readyState 0 (CONNECTING)");
        }
        if (typeof data === "function") {
          cb = data;
          data = mask = void 0;
        } else if (typeof mask === "function") {
          cb = mask;
          mask = void 0;
        }
        if (typeof data === "number") data = data.toString();
        if (this.readyState !== _WebSocket.OPEN) {
          sendAfterClose(this, data, cb);
          return;
        }
        if (mask === void 0) mask = !this._isServer;
        this._sender.ping(data || EMPTY_BUFFER, mask, cb);
      }
      /**
       * Send a pong.
       *
       * @param {*} [data] The data to send
       * @param {Boolean} [mask] Indicates whether or not to mask `data`
       * @param {Function} [cb] Callback which is executed when the pong is sent
       * @public
       */
      pong(data, mask, cb) {
        if (this.readyState === _WebSocket.CONNECTING) {
          throw new Error("WebSocket is not open: readyState 0 (CONNECTING)");
        }
        if (typeof data === "function") {
          cb = data;
          data = mask = void 0;
        } else if (typeof mask === "function") {
          cb = mask;
          mask = void 0;
        }
        if (typeof data === "number") data = data.toString();
        if (this.readyState !== _WebSocket.OPEN) {
          sendAfterClose(this, data, cb);
          return;
        }
        if (mask === void 0) mask = !this._isServer;
        this._sender.pong(data || EMPTY_BUFFER, mask, cb);
      }
      /**
       * Resume the socket.
       *
       * @public
       */
      resume() {
        if (this.readyState === _WebSocket.CONNECTING || this.readyState === _WebSocket.CLOSED) {
          return;
        }
        this._paused = false;
        if (!this._receiver._writableState.needDrain) this._socket.resume();
      }
      /**
       * Send a data message.
       *
       * @param {*} data The message to send
       * @param {Object} [options] Options object
       * @param {Boolean} [options.binary] Specifies whether `data` is binary or
       *     text
       * @param {Boolean} [options.compress] Specifies whether or not to compress
       *     `data`
       * @param {Boolean} [options.fin=true] Specifies whether the fragment is the
       *     last one
       * @param {Boolean} [options.mask] Specifies whether or not to mask `data`
       * @param {Function} [cb] Callback which is executed when data is written out
       * @public
       */
      send(data, options, cb) {
        if (this.readyState === _WebSocket.CONNECTING) {
          throw new Error("WebSocket is not open: readyState 0 (CONNECTING)");
        }
        if (typeof options === "function") {
          cb = options;
          options = {};
        }
        if (typeof data === "number") data = data.toString();
        if (this.readyState !== _WebSocket.OPEN) {
          sendAfterClose(this, data, cb);
          return;
        }
        const opts = {
          binary: typeof data !== "string",
          mask: !this._isServer,
          compress: true,
          fin: true,
          ...options
        };
        if (!this._extensions[PerMessageDeflate.extensionName]) {
          opts.compress = false;
        }
        this._sender.send(data || EMPTY_BUFFER, opts, cb);
      }
      /**
       * Forcibly close the connection.
       *
       * @public
       */
      terminate() {
        if (this.readyState === _WebSocket.CLOSED) return;
        if (this.readyState === _WebSocket.CONNECTING) {
          const msg = "WebSocket was closed before the connection was established";
          abortHandshake(this, this._req, msg);
          return;
        }
        if (this._socket) {
          this._readyState = _WebSocket.CLOSING;
          this._socket.destroy();
        }
      }
    };
    Object.defineProperty(WebSocket, "CONNECTING", {
      enumerable: true,
      value: readyStates.indexOf("CONNECTING")
    });
    Object.defineProperty(WebSocket.prototype, "CONNECTING", {
      enumerable: true,
      value: readyStates.indexOf("CONNECTING")
    });
    Object.defineProperty(WebSocket, "OPEN", {
      enumerable: true,
      value: readyStates.indexOf("OPEN")
    });
    Object.defineProperty(WebSocket.prototype, "OPEN", {
      enumerable: true,
      value: readyStates.indexOf("OPEN")
    });
    Object.defineProperty(WebSocket, "CLOSING", {
      enumerable: true,
      value: readyStates.indexOf("CLOSING")
    });
    Object.defineProperty(WebSocket.prototype, "CLOSING", {
      enumerable: true,
      value: readyStates.indexOf("CLOSING")
    });
    Object.defineProperty(WebSocket, "CLOSED", {
      enumerable: true,
      value: readyStates.indexOf("CLOSED")
    });
    Object.defineProperty(WebSocket.prototype, "CLOSED", {
      enumerable: true,
      value: readyStates.indexOf("CLOSED")
    });
    [
      "binaryType",
      "bufferedAmount",
      "extensions",
      "isPaused",
      "protocol",
      "readyState",
      "url"
    ].forEach((property) => {
      Object.defineProperty(WebSocket.prototype, property, { enumerable: true });
    });
    ["open", "error", "close", "message"].forEach((method) => {
      Object.defineProperty(WebSocket.prototype, `on${method}`, {
        enumerable: true,
        get() {
          for (const listener of this.listeners(method)) {
            if (listener[kForOnEventAttribute]) return listener[kListener];
          }
          return null;
        },
        set(handler) {
          for (const listener of this.listeners(method)) {
            if (listener[kForOnEventAttribute]) {
              this.removeListener(method, listener);
              break;
            }
          }
          if (typeof handler !== "function") return;
          this.addEventListener(method, handler, {
            [kForOnEventAttribute]: true
          });
        }
      });
    });
    WebSocket.prototype.addEventListener = addEventListener;
    WebSocket.prototype.removeEventListener = removeEventListener;
    module2.exports = WebSocket;
    function initAsClient(websocket, address, protocols, options) {
      const opts = {
        allowSynchronousEvents: true,
        autoPong: true,
        closeTimeout: CLOSE_TIMEOUT,
        protocolVersion: protocolVersions[1],
        maxBufferedChunks: 256 * 1024,
        maxFragments: 16 * 1024,
        maxPayload: 100 * 1024 * 1024,
        skipUTF8Validation: false,
        perMessageDeflate: true,
        followRedirects: false,
        maxRedirects: 10,
        ...options,
        socketPath: void 0,
        hostname: void 0,
        protocol: void 0,
        timeout: void 0,
        method: "GET",
        host: void 0,
        path: void 0,
        port: void 0
      };
      websocket._autoPong = opts.autoPong;
      websocket._closeTimeout = opts.closeTimeout;
      if (!protocolVersions.includes(opts.protocolVersion)) {
        throw new RangeError(
          `Unsupported protocol version: ${opts.protocolVersion} (supported versions: ${protocolVersions.join(", ")})`
        );
      }
      let parsedUrl;
      if (address instanceof URL2) {
        parsedUrl = address;
      } else {
        try {
          parsedUrl = new URL2(address);
        } catch {
          throw new SyntaxError(`Invalid URL: ${address}`);
        }
      }
      if (parsedUrl.protocol === "http:") {
        parsedUrl.protocol = "ws:";
      } else if (parsedUrl.protocol === "https:") {
        parsedUrl.protocol = "wss:";
      }
      websocket._url = parsedUrl.href;
      const isSecure = parsedUrl.protocol === "wss:";
      const isIpcUrl = parsedUrl.protocol === "ws+unix:";
      let invalidUrlMessage;
      if (parsedUrl.protocol !== "ws:" && !isSecure && !isIpcUrl) {
        invalidUrlMessage = `The URL's protocol must be one of "ws:", "wss:", "http:", "https:", or "ws+unix:"`;
      } else if (isIpcUrl && !parsedUrl.pathname) {
        invalidUrlMessage = "The URL's pathname is empty";
      } else if (parsedUrl.hash) {
        invalidUrlMessage = "The URL contains a fragment identifier";
      }
      if (invalidUrlMessage) {
        const err = new SyntaxError(invalidUrlMessage);
        if (websocket._redirects === 0) {
          throw err;
        } else {
          emitErrorAndClose(websocket, err);
          return;
        }
      }
      const defaultPort = isSecure ? 443 : 80;
      const key = randomBytes(16).toString("base64");
      const request = isSecure ? https.request : http2.request;
      const protocolSet = /* @__PURE__ */ new Set();
      let perMessageDeflate;
      opts.createConnection = opts.createConnection || (isSecure ? tlsConnect : netConnect);
      opts.defaultPort = opts.defaultPort || defaultPort;
      opts.port = parsedUrl.port || defaultPort;
      opts.host = parsedUrl.hostname.startsWith("[") ? parsedUrl.hostname.slice(1, -1) : parsedUrl.hostname;
      opts.headers = {
        ...opts.headers,
        "Sec-WebSocket-Version": opts.protocolVersion,
        "Sec-WebSocket-Key": key,
        Connection: "Upgrade",
        Upgrade: "websocket"
      };
      opts.path = parsedUrl.pathname + parsedUrl.search;
      opts.timeout = opts.handshakeTimeout;
      if (opts.perMessageDeflate) {
        perMessageDeflate = new PerMessageDeflate({
          ...opts.perMessageDeflate,
          isServer: false,
          maxPayload: opts.maxPayload
        });
        opts.headers["Sec-WebSocket-Extensions"] = format({
          [PerMessageDeflate.extensionName]: perMessageDeflate.offer()
        });
      }
      if (protocols.length) {
        for (const protocol of protocols) {
          if (typeof protocol !== "string" || !subprotocolRegex.test(protocol) || protocolSet.has(protocol)) {
            throw new SyntaxError(
              "An invalid or duplicated subprotocol was specified"
            );
          }
          protocolSet.add(protocol);
        }
        opts.headers["Sec-WebSocket-Protocol"] = protocols.join(",");
      }
      if (opts.origin) {
        if (opts.protocolVersion < 13) {
          opts.headers["Sec-WebSocket-Origin"] = opts.origin;
        } else {
          opts.headers.Origin = opts.origin;
        }
      }
      if (parsedUrl.username || parsedUrl.password) {
        opts.auth = `${parsedUrl.username}:${parsedUrl.password}`;
      }
      if (isIpcUrl) {
        const parts = opts.path.split(":");
        opts.socketPath = parts[0];
        opts.path = parts[1];
      }
      let req;
      if (opts.followRedirects) {
        if (websocket._redirects === 0) {
          websocket._originalIpc = isIpcUrl;
          websocket._originalSecure = isSecure;
          websocket._originalHostOrSocketPath = isIpcUrl ? opts.socketPath : parsedUrl.host;
          const headers = options && options.headers;
          options = { ...options, headers: {} };
          if (headers) {
            for (const [key2, value] of Object.entries(headers)) {
              options.headers[key2.toLowerCase()] = value;
            }
          }
        } else if (websocket.listenerCount("redirect") === 0) {
          const isSameHost = isIpcUrl ? websocket._originalIpc ? opts.socketPath === websocket._originalHostOrSocketPath : false : websocket._originalIpc ? false : parsedUrl.host === websocket._originalHostOrSocketPath;
          if (!isSameHost || websocket._originalSecure && !isSecure) {
            delete opts.headers.authorization;
            delete opts.headers.cookie;
            if (!isSameHost) delete opts.headers.host;
            opts.auth = void 0;
          }
        }
        if (opts.auth && !options.headers.authorization) {
          options.headers.authorization = "Basic " + Buffer.from(opts.auth).toString("base64");
        }
        req = websocket._req = request(opts);
        if (websocket._redirects) {
          websocket.emit("redirect", websocket.url, req);
        }
      } else {
        req = websocket._req = request(opts);
      }
      if (opts.timeout) {
        req.on("timeout", () => {
          abortHandshake(websocket, req, "Opening handshake has timed out");
        });
      }
      req.on("error", (err) => {
        if (req === null || req[kAborted]) return;
        req = websocket._req = null;
        emitErrorAndClose(websocket, err);
      });
      req.on("response", (res) => {
        const location = res.headers.location;
        const statusCode = res.statusCode;
        if (location && opts.followRedirects && statusCode >= 300 && statusCode < 400) {
          if (++websocket._redirects > opts.maxRedirects) {
            abortHandshake(websocket, req, "Maximum redirects exceeded");
            return;
          }
          req.abort();
          let addr;
          try {
            addr = new URL2(location, address);
          } catch (e) {
            const err = new SyntaxError(`Invalid URL: ${location}`);
            emitErrorAndClose(websocket, err);
            return;
          }
          initAsClient(websocket, addr, protocols, options);
        } else if (!websocket.emit("unexpected-response", req, res)) {
          abortHandshake(
            websocket,
            req,
            `Unexpected server response: ${res.statusCode}`
          );
        }
      });
      req.on("upgrade", (res, socket, head) => {
        websocket.emit("upgrade", res);
        if (websocket.readyState !== WebSocket.CONNECTING) return;
        req = websocket._req = null;
        const upgrade = res.headers.upgrade;
        if (upgrade === void 0 || upgrade.toLowerCase() !== "websocket") {
          abortHandshake(websocket, socket, "Invalid Upgrade header");
          return;
        }
        const digest = createHash("sha1").update(key + GUID).digest("base64");
        if (res.headers["sec-websocket-accept"] !== digest) {
          abortHandshake(websocket, socket, "Invalid Sec-WebSocket-Accept header");
          return;
        }
        const serverProt = res.headers["sec-websocket-protocol"];
        let protError;
        if (serverProt !== void 0) {
          if (!protocolSet.size) {
            protError = "Server sent a subprotocol but none was requested";
          } else if (!protocolSet.has(serverProt)) {
            protError = "Server sent an invalid subprotocol";
          }
        } else if (protocolSet.size) {
          protError = "Server sent no subprotocol";
        }
        if (protError) {
          abortHandshake(websocket, socket, protError);
          return;
        }
        if (serverProt) websocket._protocol = serverProt;
        const secWebSocketExtensions = res.headers["sec-websocket-extensions"];
        if (secWebSocketExtensions !== void 0) {
          if (!perMessageDeflate) {
            const message = "Server sent a Sec-WebSocket-Extensions header but no extension was requested";
            abortHandshake(websocket, socket, message);
            return;
          }
          let extensions;
          try {
            extensions = parse(secWebSocketExtensions);
          } catch (err) {
            const message = "Invalid Sec-WebSocket-Extensions header";
            abortHandshake(websocket, socket, message);
            return;
          }
          const extensionNames = Object.keys(extensions);
          if (extensionNames.length !== 1 || extensionNames[0] !== PerMessageDeflate.extensionName) {
            const message = "Server indicated an extension that was not requested";
            abortHandshake(websocket, socket, message);
            return;
          }
          try {
            perMessageDeflate.accept(extensions[PerMessageDeflate.extensionName]);
          } catch (err) {
            const message = "Invalid Sec-WebSocket-Extensions header";
            abortHandshake(websocket, socket, message);
            return;
          }
          websocket._extensions[PerMessageDeflate.extensionName] = perMessageDeflate;
        }
        websocket.setSocket(socket, head, {
          allowSynchronousEvents: opts.allowSynchronousEvents,
          generateMask: opts.generateMask,
          maxBufferedChunks: opts.maxBufferedChunks,
          maxFragments: opts.maxFragments,
          maxPayload: opts.maxPayload,
          skipUTF8Validation: opts.skipUTF8Validation
        });
      });
      if (opts.finishRequest) {
        opts.finishRequest(req, websocket);
      } else {
        req.end();
      }
    }
    function emitErrorAndClose(websocket, err) {
      websocket._readyState = WebSocket.CLOSING;
      websocket._errorEmitted = true;
      websocket.emit("error", err);
      websocket.emitClose();
    }
    function netConnect(options) {
      options.path = options.socketPath;
      return net.connect(options);
    }
    function tlsConnect(options) {
      options.path = void 0;
      if (!options.servername && options.servername !== "") {
        options.servername = net.isIP(options.host) ? "" : options.host;
      }
      return tls.connect(options);
    }
    function abortHandshake(websocket, stream, message) {
      websocket._readyState = WebSocket.CLOSING;
      const err = new Error(message);
      Error.captureStackTrace(err, abortHandshake);
      if (stream.setHeader) {
        stream[kAborted] = true;
        stream.abort();
        if (stream.socket && !stream.socket.destroyed) {
          stream.socket.destroy();
        }
        process.nextTick(emitErrorAndClose, websocket, err);
      } else {
        stream.destroy(err);
        stream.once("error", websocket.emit.bind(websocket, "error"));
        stream.once("close", websocket.emitClose.bind(websocket));
      }
    }
    function sendAfterClose(websocket, data, cb) {
      if (data) {
        const length = isBlob(data) ? data.size : toBuffer(data).length;
        if (websocket._socket) websocket._sender._bufferedBytes += length;
        else websocket._bufferedAmount += length;
      }
      if (cb) {
        const err = new Error(
          `WebSocket is not open: readyState ${websocket.readyState} (${readyStates[websocket.readyState]})`
        );
        process.nextTick(cb, err);
      }
    }
    function receiverOnConclude(code, reason) {
      const websocket = this[kWebSocket];
      websocket._closeFrameReceived = true;
      websocket._closeMessage = reason;
      websocket._closeCode = code;
      if (websocket._socket[kWebSocket] === void 0) return;
      websocket._socket.removeListener("data", socketOnData);
      process.nextTick(resume, websocket._socket);
      if (code === 1005) websocket.close();
      else websocket.close(code, reason);
    }
    function receiverOnDrain() {
      const websocket = this[kWebSocket];
      if (!websocket.isPaused) websocket._socket.resume();
    }
    function receiverOnError(err) {
      const websocket = this[kWebSocket];
      if (websocket._socket[kWebSocket] !== void 0) {
        websocket._socket.removeListener("data", socketOnData);
        process.nextTick(resume, websocket._socket);
        websocket.close(err[kStatusCode]);
      }
      if (!websocket._errorEmitted) {
        websocket._errorEmitted = true;
        websocket.emit("error", err);
      }
    }
    function receiverOnFinish() {
      this[kWebSocket].emitClose();
    }
    function receiverOnMessage(data, isBinary) {
      this[kWebSocket].emit("message", data, isBinary);
    }
    function receiverOnPing(data) {
      const websocket = this[kWebSocket];
      if (websocket._autoPong) websocket.pong(data, !this._isServer, NOOP);
      websocket.emit("ping", data);
    }
    function receiverOnPong(data) {
      this[kWebSocket].emit("pong", data);
    }
    function resume(stream) {
      stream.resume();
    }
    function senderOnError(err) {
      const websocket = this[kWebSocket];
      if (websocket.readyState === WebSocket.CLOSED) return;
      if (websocket.readyState === WebSocket.OPEN) {
        websocket._readyState = WebSocket.CLOSING;
        setCloseTimer(websocket);
      }
      this._socket.end();
      if (!websocket._errorEmitted) {
        websocket._errorEmitted = true;
        websocket.emit("error", err);
      }
    }
    function setCloseTimer(websocket) {
      websocket._closeTimer = setTimeout(
        websocket._socket.destroy.bind(websocket._socket),
        websocket._closeTimeout
      );
    }
    function socketOnClose() {
      const websocket = this[kWebSocket];
      this.removeListener("close", socketOnClose);
      this.removeListener("data", socketOnData);
      this.removeListener("end", socketOnEnd);
      websocket._readyState = WebSocket.CLOSING;
      if (!this._readableState.endEmitted && !websocket._closeFrameReceived && !websocket._receiver._writableState.errorEmitted && this._readableState.length !== 0) {
        const chunk = this.read(this._readableState.length);
        websocket._receiver.write(chunk);
      }
      websocket._receiver.end();
      this[kWebSocket] = void 0;
      clearTimeout(websocket._closeTimer);
      if (websocket._receiver._writableState.finished || websocket._receiver._writableState.errorEmitted) {
        websocket.emitClose();
      } else {
        websocket._receiver.on("error", receiverOnFinish);
        websocket._receiver.on("finish", receiverOnFinish);
      }
    }
    function socketOnData(chunk) {
      if (!this[kWebSocket]._receiver.write(chunk)) {
        this.pause();
      }
    }
    function socketOnEnd() {
      const websocket = this[kWebSocket];
      websocket._readyState = WebSocket.CLOSING;
      websocket._receiver.end();
      this.end();
    }
    function socketOnError() {
      const websocket = this[kWebSocket];
      this.removeListener("error", socketOnError);
      this.on("error", NOOP);
      if (websocket) {
        websocket._readyState = WebSocket.CLOSING;
        this.destroy();
      }
    }
  }
});

// node_modules/ws/lib/stream.js
var require_stream = __commonJS({
  "node_modules/ws/lib/stream.js"(exports2, module2) {
    "use strict";
    var WebSocket = require_websocket();
    var { Duplex } = require("stream");
    function emitClose(stream) {
      stream.emit("close");
    }
    function duplexOnEnd() {
      if (!this.destroyed && this._writableState.finished) {
        this.destroy();
      }
    }
    function duplexOnError(err) {
      this.removeListener("error", duplexOnError);
      this.destroy();
      if (this.listenerCount("error") === 0) {
        this.emit("error", err);
      }
    }
    function createWebSocketStream(ws2, options) {
      let terminateOnDestroy = true;
      const duplex = new Duplex({
        ...options,
        autoDestroy: false,
        emitClose: false,
        objectMode: false,
        writableObjectMode: false
      });
      ws2.on("message", function message(msg, isBinary) {
        const data = !isBinary && duplex._readableState.objectMode ? msg.toString() : msg;
        if (!duplex.push(data)) ws2.pause();
      });
      ws2.once("error", function error(err) {
        if (duplex.destroyed) return;
        terminateOnDestroy = false;
        duplex.destroy(err);
      });
      ws2.once("close", function close() {
        if (duplex.destroyed) return;
        duplex.push(null);
      });
      duplex._destroy = function(err, callback) {
        if (ws2.readyState === ws2.CLOSED) {
          callback(err);
          process.nextTick(emitClose, duplex);
          return;
        }
        let called = false;
        ws2.once("error", function error(err2) {
          called = true;
          callback(err2);
        });
        ws2.once("close", function close() {
          if (!called) callback(err);
          process.nextTick(emitClose, duplex);
        });
        if (terminateOnDestroy) ws2.terminate();
      };
      duplex._final = function(callback) {
        if (ws2.readyState === ws2.CONNECTING) {
          ws2.once("open", function open() {
            duplex._final(callback);
          });
          return;
        }
        if (ws2._socket === null) return;
        if (ws2._socket._writableState.finished) {
          callback();
          if (duplex._readableState.endEmitted) duplex.destroy();
        } else {
          ws2._socket.once("finish", function finish() {
            callback();
          });
          ws2.close();
        }
      };
      duplex._read = function() {
        if (ws2.isPaused) ws2.resume();
      };
      duplex._write = function(chunk, encoding, callback) {
        if (ws2.readyState === ws2.CONNECTING) {
          ws2.once("open", function open() {
            duplex._write(chunk, encoding, callback);
          });
          return;
        }
        ws2.send(chunk, callback);
      };
      duplex.on("end", duplexOnEnd);
      duplex.on("error", duplexOnError);
      return duplex;
    }
    module2.exports = createWebSocketStream;
  }
});

// node_modules/ws/lib/subprotocol.js
var require_subprotocol = __commonJS({
  "node_modules/ws/lib/subprotocol.js"(exports2, module2) {
    "use strict";
    var { tokenChars } = require_validation();
    function parse(header) {
      const protocols = /* @__PURE__ */ new Set();
      let start = -1;
      let end = -1;
      let i = 0;
      for (i; i < header.length; i++) {
        const code = header.charCodeAt(i);
        if (end === -1 && tokenChars[code] === 1) {
          if (start === -1) start = i;
        } else if (i !== 0 && (code === 32 || code === 9)) {
          if (end === -1 && start !== -1) end = i;
        } else if (code === 44) {
          if (start === -1) {
            throw new SyntaxError(`Unexpected character at index ${i}`);
          }
          if (end === -1) end = i;
          const protocol2 = header.slice(start, end);
          if (protocols.has(protocol2)) {
            throw new SyntaxError(`The "${protocol2}" subprotocol is duplicated`);
          }
          protocols.add(protocol2);
          start = end = -1;
        } else {
          throw new SyntaxError(`Unexpected character at index ${i}`);
        }
      }
      if (start === -1 || end !== -1) {
        throw new SyntaxError("Unexpected end of input");
      }
      const protocol = header.slice(start, i);
      if (protocols.has(protocol)) {
        throw new SyntaxError(`The "${protocol}" subprotocol is duplicated`);
      }
      protocols.add(protocol);
      return protocols;
    }
    module2.exports = { parse };
  }
});

// node_modules/ws/lib/websocket-server.js
var require_websocket_server = __commonJS({
  "node_modules/ws/lib/websocket-server.js"(exports2, module2) {
    "use strict";
    var EventEmitter = require("events");
    var http2 = require("http");
    var { Duplex } = require("stream");
    var { createHash } = require("crypto");
    var extension = require_extension();
    var PerMessageDeflate = require_permessage_deflate();
    var subprotocol = require_subprotocol();
    var WebSocket = require_websocket();
    var { CLOSE_TIMEOUT, GUID, kWebSocket } = require_constants();
    var keyRegex = /^[+/0-9A-Za-z]{22}==$/;
    var RUNNING = 0;
    var CLOSING = 1;
    var CLOSED = 2;
    var WebSocketServer = class extends EventEmitter {
      /**
       * Create a `WebSocketServer` instance.
       *
       * @param {Object} options Configuration options
       * @param {Boolean} [options.allowSynchronousEvents=true] Specifies whether
       *     any of the `'message'`, `'ping'`, and `'pong'` events can be emitted
       *     multiple times in the same tick
       * @param {Boolean} [options.autoPong=true] Specifies whether or not to
       *     automatically send a pong in response to a ping
       * @param {Number} [options.backlog=511] The maximum length of the queue of
       *     pending connections
       * @param {Boolean} [options.clientTracking=true] Specifies whether or not to
       *     track clients
       * @param {Number} [options.closeTimeout=30000] Duration in milliseconds to
       *     wait for the closing handshake to finish after `websocket.close()` is
       *     called
       * @param {Function} [options.handleProtocols] A hook to handle protocols
       * @param {String} [options.host] The hostname where to bind the server
       * @param {Number} [options.maxBufferedChunks=262144] The maximum number of
       *     buffered data chunks
       * @param {Number} [options.maxFragments=16384] The maximum number of message
       *     fragments
       * @param {Number} [options.maxPayload=104857600] The maximum allowed message
       *     size
       * @param {Boolean} [options.noServer=false] Enable no server mode
       * @param {String} [options.path] Accept only connections matching this path
       * @param {(Boolean|Object)} [options.perMessageDeflate=false] Enable/disable
       *     permessage-deflate
       * @param {Number} [options.port] The port where to bind the server
       * @param {(http.Server|https.Server)} [options.server] A pre-created HTTP/S
       *     server to use
       * @param {Boolean} [options.skipUTF8Validation=false] Specifies whether or
       *     not to skip UTF-8 validation for text and close messages
       * @param {Function} [options.verifyClient] A hook to reject connections
       * @param {Function} [options.WebSocket=WebSocket] Specifies the `WebSocket`
       *     class to use. It must be the `WebSocket` class or class that extends it
       * @param {Function} [callback] A listener for the `listening` event
       */
      constructor(options, callback) {
        super();
        options = {
          allowSynchronousEvents: true,
          autoPong: true,
          maxBufferedChunks: 256 * 1024,
          maxFragments: 16 * 1024,
          maxPayload: 100 * 1024 * 1024,
          skipUTF8Validation: false,
          perMessageDeflate: false,
          handleProtocols: null,
          clientTracking: true,
          closeTimeout: CLOSE_TIMEOUT,
          verifyClient: null,
          noServer: false,
          backlog: null,
          // use default (511 as implemented in net.js)
          server: null,
          host: null,
          path: null,
          port: null,
          WebSocket,
          ...options
        };
        if (options.port == null && !options.server && !options.noServer || options.port != null && (options.server || options.noServer) || options.server && options.noServer) {
          throw new TypeError(
            'One and only one of the "port", "server", or "noServer" options must be specified'
          );
        }
        if (options.port != null) {
          this._server = http2.createServer((req, res) => {
            const body = http2.STATUS_CODES[426];
            res.writeHead(426, {
              "Content-Length": body.length,
              "Content-Type": "text/plain"
            });
            res.end(body);
          });
          this._server.listen(
            options.port,
            options.host,
            options.backlog,
            callback
          );
        } else if (options.server) {
          this._server = options.server;
        }
        if (this._server) {
          const emitConnection = this.emit.bind(this, "connection");
          this._removeListeners = addListeners(this._server, {
            listening: this.emit.bind(this, "listening"),
            error: this.emit.bind(this, "error"),
            upgrade: (req, socket, head) => {
              this.handleUpgrade(req, socket, head, emitConnection);
            }
          });
        }
        if (options.perMessageDeflate === true) options.perMessageDeflate = {};
        if (options.clientTracking) {
          this.clients = /* @__PURE__ */ new Set();
          this._shouldEmitClose = false;
        }
        this.options = options;
        this._state = RUNNING;
      }
      /**
       * Returns the bound address, the address family name, and port of the server
       * as reported by the operating system if listening on an IP socket.
       * If the server is listening on a pipe or UNIX domain socket, the name is
       * returned as a string.
       *
       * @return {(Object|String|null)} The address of the server
       * @public
       */
      address() {
        if (this.options.noServer) {
          throw new Error('The server is operating in "noServer" mode');
        }
        if (!this._server) return null;
        return this._server.address();
      }
      /**
       * Stop the server from accepting new connections and emit the `'close'` event
       * when all existing connections are closed.
       *
       * @param {Function} [cb] A one-time listener for the `'close'` event
       * @public
       */
      close(cb) {
        if (this._state === CLOSED) {
          if (cb) {
            this.once("close", () => {
              cb(new Error("The server is not running"));
            });
          }
          process.nextTick(emitClose, this);
          return;
        }
        if (cb) this.once("close", cb);
        if (this._state === CLOSING) return;
        this._state = CLOSING;
        if (this.options.noServer || this.options.server) {
          if (this._server) {
            this._removeListeners();
            this._removeListeners = this._server = null;
          }
          if (this.clients) {
            if (!this.clients.size) {
              process.nextTick(emitClose, this);
            } else {
              this._shouldEmitClose = true;
            }
          } else {
            process.nextTick(emitClose, this);
          }
        } else {
          const server2 = this._server;
          this._removeListeners();
          this._removeListeners = this._server = null;
          server2.close(() => {
            emitClose(this);
          });
        }
      }
      /**
       * See if a given request should be handled by this server instance.
       *
       * @param {http.IncomingMessage} req Request object to inspect
       * @return {Boolean} `true` if the request is valid, else `false`
       * @public
       */
      shouldHandle(req) {
        if (this.options.path) {
          const index = req.url.indexOf("?");
          const pathname = index !== -1 ? req.url.slice(0, index) : req.url;
          if (pathname !== this.options.path) return false;
        }
        return true;
      }
      /**
       * Handle a HTTP Upgrade request.
       *
       * @param {http.IncomingMessage} req The request object
       * @param {Duplex} socket The network socket between the server and client
       * @param {Buffer} head The first packet of the upgraded stream
       * @param {Function} cb Callback
       * @public
       */
      handleUpgrade(req, socket, head, cb) {
        socket.on("error", socketOnError);
        const key = req.headers["sec-websocket-key"];
        const upgrade = req.headers.upgrade;
        const version = +req.headers["sec-websocket-version"];
        if (req.method !== "GET") {
          const message = "Invalid HTTP method";
          abortHandshakeOrEmitwsClientError(this, req, socket, 405, message);
          return;
        }
        if (upgrade === void 0 || upgrade.toLowerCase() !== "websocket") {
          const message = "Invalid Upgrade header";
          abortHandshakeOrEmitwsClientError(this, req, socket, 400, message);
          return;
        }
        if (key === void 0 || !keyRegex.test(key)) {
          const message = "Missing or invalid Sec-WebSocket-Key header";
          abortHandshakeOrEmitwsClientError(this, req, socket, 400, message);
          return;
        }
        if (version !== 13 && version !== 8) {
          const message = "Missing or invalid Sec-WebSocket-Version header";
          abortHandshakeOrEmitwsClientError(this, req, socket, 400, message, {
            "Sec-WebSocket-Version": "13, 8"
          });
          return;
        }
        if (!this.shouldHandle(req)) {
          abortHandshake(socket, 400);
          return;
        }
        const secWebSocketProtocol = req.headers["sec-websocket-protocol"];
        let protocols = /* @__PURE__ */ new Set();
        if (secWebSocketProtocol !== void 0) {
          try {
            protocols = subprotocol.parse(secWebSocketProtocol);
          } catch (err) {
            const message = "Invalid Sec-WebSocket-Protocol header";
            abortHandshakeOrEmitwsClientError(this, req, socket, 400, message);
            return;
          }
        }
        const secWebSocketExtensions = req.headers["sec-websocket-extensions"];
        const extensions = {};
        if (this.options.perMessageDeflate && secWebSocketExtensions !== void 0) {
          const perMessageDeflate = new PerMessageDeflate({
            ...this.options.perMessageDeflate,
            isServer: true,
            maxPayload: this.options.maxPayload
          });
          try {
            const offers = extension.parse(secWebSocketExtensions);
            if (offers[PerMessageDeflate.extensionName]) {
              perMessageDeflate.accept(offers[PerMessageDeflate.extensionName]);
              extensions[PerMessageDeflate.extensionName] = perMessageDeflate;
            }
          } catch (err) {
            const message = "Invalid or unacceptable Sec-WebSocket-Extensions header";
            abortHandshakeOrEmitwsClientError(this, req, socket, 400, message);
            return;
          }
        }
        if (this.options.verifyClient) {
          const info = {
            origin: req.headers[`${version === 8 ? "sec-websocket-origin" : "origin"}`],
            secure: !!(req.socket.authorized || req.socket.encrypted),
            req
          };
          if (this.options.verifyClient.length === 2) {
            this.options.verifyClient(info, (verified, code, message, headers) => {
              if (!verified) {
                return abortHandshake(socket, code || 401, message, headers);
              }
              this.completeUpgrade(
                extensions,
                key,
                protocols,
                req,
                socket,
                head,
                cb
              );
            });
            return;
          }
          if (!this.options.verifyClient(info)) return abortHandshake(socket, 401);
        }
        this.completeUpgrade(extensions, key, protocols, req, socket, head, cb);
      }
      /**
       * Upgrade the connection to WebSocket.
       *
       * @param {Object} extensions The accepted extensions
       * @param {String} key The value of the `Sec-WebSocket-Key` header
       * @param {Set} protocols The subprotocols
       * @param {http.IncomingMessage} req The request object
       * @param {Duplex} socket The network socket between the server and client
       * @param {Buffer} head The first packet of the upgraded stream
       * @param {Function} cb Callback
       * @throws {Error} If called more than once with the same socket
       * @private
       */
      completeUpgrade(extensions, key, protocols, req, socket, head, cb) {
        if (!socket.readable || !socket.writable) return socket.destroy();
        if (socket[kWebSocket]) {
          throw new Error(
            "server.handleUpgrade() was called more than once with the same socket, possibly due to a misconfiguration"
          );
        }
        if (this._state > RUNNING) return abortHandshake(socket, 503);
        const digest = createHash("sha1").update(key + GUID).digest("base64");
        const headers = [
          "HTTP/1.1 101 Switching Protocols",
          "Upgrade: websocket",
          "Connection: Upgrade",
          `Sec-WebSocket-Accept: ${digest}`
        ];
        const ws2 = new this.options.WebSocket(null, void 0, this.options);
        if (protocols.size) {
          const protocol = this.options.handleProtocols ? this.options.handleProtocols(protocols, req) : protocols.values().next().value;
          if (protocol) {
            headers.push(`Sec-WebSocket-Protocol: ${protocol}`);
            ws2._protocol = protocol;
          }
        }
        if (extensions[PerMessageDeflate.extensionName]) {
          const params = extensions[PerMessageDeflate.extensionName].params;
          const value = extension.format({
            [PerMessageDeflate.extensionName]: [params]
          });
          headers.push(`Sec-WebSocket-Extensions: ${value}`);
          ws2._extensions = extensions;
        }
        this.emit("headers", headers, req);
        socket.write(headers.concat("\r\n").join("\r\n"));
        socket.removeListener("error", socketOnError);
        ws2.setSocket(socket, head, {
          allowSynchronousEvents: this.options.allowSynchronousEvents,
          maxBufferedChunks: this.options.maxBufferedChunks,
          maxFragments: this.options.maxFragments,
          maxPayload: this.options.maxPayload,
          skipUTF8Validation: this.options.skipUTF8Validation
        });
        if (this.clients) {
          this.clients.add(ws2);
          ws2.on("close", () => {
            this.clients.delete(ws2);
            if (this._shouldEmitClose && !this.clients.size) {
              process.nextTick(emitClose, this);
            }
          });
        }
        cb(ws2, req);
      }
    };
    module2.exports = WebSocketServer;
    function addListeners(server2, map) {
      for (const event of Object.keys(map)) server2.on(event, map[event]);
      return function removeListeners() {
        for (const event of Object.keys(map)) {
          server2.removeListener(event, map[event]);
        }
      };
    }
    function emitClose(server2) {
      server2._state = CLOSED;
      server2.emit("close");
    }
    function socketOnError() {
      this.destroy();
    }
    function abortHandshake(socket, code, message, headers) {
      message = message || http2.STATUS_CODES[code];
      headers = {
        Connection: "close",
        "Content-Type": "text/html",
        "Content-Length": Buffer.byteLength(message),
        ...headers
      };
      socket.once("finish", socket.destroy);
      socket.end(
        `HTTP/1.1 ${code} ${http2.STATUS_CODES[code]}\r
` + Object.keys(headers).map((h) => `${h}: ${headers[h]}`).join("\r\n") + "\r\n\r\n" + message
      );
    }
    function abortHandshakeOrEmitwsClientError(server2, req, socket, code, message, headers) {
      if (server2.listenerCount("wsClientError")) {
        const err = new Error(message);
        Error.captureStackTrace(err, abortHandshakeOrEmitwsClientError);
        server2.emit("wsClientError", err, socket, req);
      } else {
        abortHandshake(socket, code, message, headers);
      }
    }
  }
});

// node_modules/ws/index.js
var require_ws = __commonJS({
  "node_modules/ws/index.js"(exports2, module2) {
    "use strict";
    var createWebSocketStream = require_stream();
    var extension = require_extension();
    var PerMessageDeflate = require_permessage_deflate();
    var Receiver = require_receiver();
    var Sender = require_sender();
    var subprotocol = require_subprotocol();
    var WebSocket = require_websocket();
    var WebSocketServer = require_websocket_server();
    WebSocket.createWebSocketStream = createWebSocketStream;
    WebSocket.extension = extension;
    WebSocket.PerMessageDeflate = PerMessageDeflate;
    WebSocket.Receiver = Receiver;
    WebSocket.Sender = Sender;
    WebSocket.Server = WebSocketServer;
    WebSocket.subprotocol = subprotocol;
    WebSocket.WebSocket = WebSocket;
    WebSocket.WebSocketServer = WebSocketServer;
    module2.exports = WebSocket;
  }
});

// node_modules/ipaddr.js/lib/ipaddr.js
var require_ipaddr = __commonJS({
  "node_modules/ipaddr.js/lib/ipaddr.js"(exports2, module2) {
    (function(root) {
      "use strict";
      const ipv4Part = "(0?\\d+|0x[a-f0-9]+)";
      const ipv4Regexes = {
        fourOctet: new RegExp(`^${ipv4Part}\\.${ipv4Part}\\.${ipv4Part}\\.${ipv4Part}$`, "i"),
        threeOctet: new RegExp(`^${ipv4Part}\\.${ipv4Part}\\.${ipv4Part}$`, "i"),
        twoOctet: new RegExp(`^${ipv4Part}\\.${ipv4Part}$`, "i"),
        longValue: new RegExp(`^${ipv4Part}$`, "i")
      };
      const octalRegex = new RegExp(`^0[0-7]+$`, "i");
      const hexRegex = new RegExp(`^0x[a-f0-9]+$`, "i");
      const zoneIndex = "%[0-9a-z]{1,}";
      const ipv6Part = "(?:[0-9a-f]+::?)+";
      const ipv6Regexes = {
        zoneIndex: new RegExp(zoneIndex, "i"),
        "native": new RegExp(`^(::)?(${ipv6Part})?([0-9a-f]+)?(::)?(${zoneIndex})?$`, "i"),
        deprecatedTransitional: new RegExp(`^(?:::)(${ipv4Part}\\.${ipv4Part}\\.${ipv4Part}\\.${ipv4Part}(${zoneIndex})?)$`, "i"),
        transitional: new RegExp(`^((?:${ipv6Part})|(?:::)(?:${ipv6Part})?)${ipv4Part}\\.${ipv4Part}\\.${ipv4Part}\\.${ipv4Part}(${zoneIndex})?$`, "i")
      };
      function expandIPv6(string, parts) {
        if (string.indexOf("::") !== string.lastIndexOf("::")) {
          return null;
        }
        let colonCount = 0;
        let lastColon = -1;
        let zoneId = (string.match(ipv6Regexes.zoneIndex) || [])[0];
        let replacement, replacementCount;
        if (zoneId) {
          zoneId = zoneId.substring(1);
          string = string.replace(/%.+$/, "");
        }
        while ((lastColon = string.indexOf(":", lastColon + 1)) >= 0) {
          colonCount++;
        }
        if (string.substr(0, 2) === "::") {
          colonCount--;
        }
        if (string.substr(-2, 2) === "::") {
          colonCount--;
        }
        if (colonCount >= parts) {
          return null;
        }
        replacementCount = parts - colonCount;
        replacement = ":";
        while (replacementCount--) {
          replacement += "0:";
        }
        string = string.replace("::", replacement);
        if (string[0] === ":") {
          string = string.slice(1);
        }
        if (string[string.length - 1] === ":") {
          string = string.slice(0, -1);
        }
        parts = (function() {
          const ref = string.split(":");
          const results = [];
          for (let i = 0; i < ref.length; i++) {
            results.push(ref[i].length > 4 ? NaN : parseInt(ref[i], 16));
          }
          return results;
        })();
        return {
          parts,
          zoneId
        };
      }
      function matchCIDR(first, second, partSize, cidrBits) {
        if (first.length !== second.length) {
          throw new Error("ipaddr: cannot match CIDR for objects with different lengths");
        }
        let part = 0;
        let shift;
        while (cidrBits > 0) {
          shift = partSize - cidrBits;
          if (shift < 0) {
            shift = 0;
          }
          if (first[part] >> shift !== second[part] >> shift) {
            return false;
          }
          cidrBits -= partSize;
          part += 1;
        }
        return true;
      }
      function parseIntAuto(string) {
        if (hexRegex.test(string)) {
          return parseInt(string, 16);
        }
        if (string[0] === "0" && !isNaN(parseInt(string[1], 10))) {
          if (octalRegex.test(string)) {
            return parseInt(string, 8);
          }
          throw new Error(`ipaddr: cannot parse ${string} as octal`);
        }
        return parseInt(string, 10);
      }
      function padPart(part, length) {
        while (part.length < length) {
          part = `0${part}`;
        }
        return part;
      }
      const ipaddr = {};
      ipaddr.IPv4 = (function() {
        function IPv4(octets) {
          if (octets.length !== 4) {
            throw new Error("ipaddr: ipv4 octet count should be 4");
          }
          let i, octet;
          for (i = 0; i < octets.length; i++) {
            octet = octets[i];
            if (!(0 <= octet && octet <= 255)) {
              throw new Error("ipaddr: ipv4 octet should fit in 8 bits");
            }
          }
          this.octets = octets;
        }
        IPv4.prototype.SpecialRanges = {
          unspecified: [[new IPv4([0, 0, 0, 0]), 8]],
          broadcast: [[new IPv4([255, 255, 255, 255]), 32]],
          // RFC3171
          multicast: [[new IPv4([224, 0, 0, 0]), 4]],
          // RFC3927
          linkLocal: [[new IPv4([169, 254, 0, 0]), 16]],
          // RFC5735
          loopback: [[new IPv4([127, 0, 0, 0]), 8]],
          // RFC6598
          carrierGradeNat: [[new IPv4([100, 64, 0, 0]), 10]],
          // RFC1918
          "private": [
            [new IPv4([10, 0, 0, 0]), 8],
            [new IPv4([172, 16, 0, 0]), 12],
            [new IPv4([192, 168, 0, 0]), 16]
          ],
          // Reserved and testing-only ranges; RFCs 5735, 5737, 2544, 1700
          reserved: [
            [new IPv4([192, 0, 0, 0]), 24],
            [new IPv4([192, 0, 2, 0]), 24],
            [new IPv4([192, 88, 99, 0]), 24],
            [new IPv4([198, 18, 0, 0]), 15],
            [new IPv4([198, 51, 100, 0]), 24],
            [new IPv4([203, 0, 113, 0]), 24],
            [new IPv4([240, 0, 0, 0]), 4]
          ],
          // RFC7534, RFC7535
          as112: [
            [new IPv4([192, 175, 48, 0]), 24],
            [new IPv4([192, 31, 196, 0]), 24]
          ],
          // RFC7450
          amt: [
            [new IPv4([192, 52, 193, 0]), 24]
          ]
        };
        IPv4.prototype.kind = function() {
          return "ipv4";
        };
        IPv4.prototype.match = function(other, cidrRange) {
          let ref;
          if (cidrRange === void 0) {
            ref = other;
            other = ref[0];
            cidrRange = ref[1];
          }
          if (other.kind() !== "ipv4") {
            throw new Error("ipaddr: cannot match ipv4 address with non-ipv4 one");
          }
          return matchCIDR(this.octets, other.octets, 8, cidrRange);
        };
        IPv4.prototype.prefixLengthFromSubnetMask = function() {
          let cidr = 0;
          let stop = false;
          const zerotable = {
            0: 8,
            128: 7,
            192: 6,
            224: 5,
            240: 4,
            248: 3,
            252: 2,
            254: 1,
            255: 0
          };
          let i, octet, zeros;
          for (i = 3; i >= 0; i -= 1) {
            octet = this.octets[i];
            if (octet in zerotable) {
              zeros = zerotable[octet];
              if (stop && zeros !== 0) {
                return null;
              }
              if (zeros !== 8) {
                stop = true;
              }
              cidr += zeros;
            } else {
              return null;
            }
          }
          return 32 - cidr;
        };
        IPv4.prototype.range = function() {
          return ipaddr.subnetMatch(this, this.SpecialRanges);
        };
        IPv4.prototype.toByteArray = function() {
          return this.octets.slice(0);
        };
        IPv4.prototype.toIPv4MappedAddress = function() {
          return ipaddr.IPv6.parse(`::ffff:${this.toString()}`);
        };
        IPv4.prototype.toNormalizedString = function() {
          return this.toString();
        };
        IPv4.prototype.toString = function() {
          return this.octets.join(".");
        };
        return IPv4;
      })();
      ipaddr.IPv4.broadcastAddressFromCIDR = function(string) {
        try {
          const cidr = this.parseCIDR(string);
          const ipInterfaceOctets = cidr[0].toByteArray();
          const subnetMaskOctets = this.subnetMaskFromPrefixLength(cidr[1]).toByteArray();
          const octets = [];
          let i = 0;
          while (i < 4) {
            octets.push(parseInt(ipInterfaceOctets[i], 10) | parseInt(subnetMaskOctets[i], 10) ^ 255);
            i++;
          }
          return new this(octets);
        } catch (e) {
          throw new Error("ipaddr: the address does not have IPv4 CIDR format", { cause: e });
        }
      };
      ipaddr.IPv4.isIPv4 = function(string) {
        return this.parser(string) !== null;
      };
      ipaddr.IPv4.isValid = function(string) {
        try {
          new this(this.parser(string));
          return true;
        } catch {
          return false;
        }
      };
      ipaddr.IPv4.isValidCIDR = function(string) {
        try {
          this.parseCIDR(string);
          return true;
        } catch {
          return false;
        }
      };
      ipaddr.IPv4.isValidFourPartDecimal = function(string) {
        if (ipaddr.IPv4.isValid(string) && string.match(/^(0|[1-9]\d*)(\.(0|[1-9]\d*)){3}$/)) {
          return true;
        } else {
          return false;
        }
      };
      ipaddr.IPv4.isValidCIDRFourPartDecimal = function(string) {
        const match = string.match(/^(.+)\/(\d+)$/);
        if (!ipaddr.IPv4.isValidCIDR(string) || !match) {
          return false;
        }
        return ipaddr.IPv4.isValidFourPartDecimal(match[1]);
      };
      ipaddr.IPv4.networkAddressFromCIDR = function(string) {
        let cidr, i, ipInterfaceOctets, octets, subnetMaskOctets;
        try {
          cidr = this.parseCIDR(string);
          ipInterfaceOctets = cidr[0].toByteArray();
          subnetMaskOctets = this.subnetMaskFromPrefixLength(cidr[1]).toByteArray();
          octets = [];
          i = 0;
          while (i < 4) {
            octets.push(parseInt(ipInterfaceOctets[i], 10) & parseInt(subnetMaskOctets[i], 10));
            i++;
          }
          return new this(octets);
        } catch (e) {
          throw new Error("ipaddr: the address does not have IPv4 CIDR format", { cause: e });
        }
      };
      ipaddr.IPv4.parse = function(string) {
        const parts = this.parser(string);
        if (parts === null) {
          throw new Error("ipaddr: string is not formatted like an IPv4 Address");
        }
        return new this(parts);
      };
      ipaddr.IPv4.parseCIDR = function(string) {
        let match;
        if (match = string.match(/^(.+)\/(\d+)$/)) {
          const maskLength = parseInt(match[2]);
          if (maskLength >= 0 && maskLength <= 32) {
            const parsed = [this.parse(match[1]), maskLength];
            Object.defineProperty(parsed, "toString", {
              value: function() {
                return this.join("/");
              }
            });
            return parsed;
          }
        }
        throw new Error("ipaddr: string is not formatted like an IPv4 CIDR range");
      };
      ipaddr.IPv4.parser = function(string) {
        let match, part, value;
        if (match = string.match(ipv4Regexes.fourOctet)) {
          return (function() {
            const ref = match.slice(1, 6);
            const results = [];
            for (let i = 0; i < ref.length; i++) {
              part = ref[i];
              results.push(parseIntAuto(part));
            }
            return results;
          })();
        } else if (match = string.match(ipv4Regexes.longValue)) {
          value = parseIntAuto(match[1]);
          if (value > 4294967295 || value < 0) {
            throw new Error("ipaddr: address outside defined range");
          }
          return (function() {
            const results = [];
            let shift;
            for (shift = 0; shift <= 24; shift += 8) {
              results.push(value >> shift & 255);
            }
            return results;
          })().reverse();
        } else if (match = string.match(ipv4Regexes.twoOctet)) {
          return (function() {
            const ref = match.slice(1, 4);
            const results = [];
            value = parseIntAuto(ref[1]);
            if (value > 16777215 || value < 0) {
              throw new Error("ipaddr: address outside defined range");
            }
            results.push(parseIntAuto(ref[0]));
            results.push(value >> 16 & 255);
            results.push(value >> 8 & 255);
            results.push(value & 255);
            return results;
          })();
        } else if (match = string.match(ipv4Regexes.threeOctet)) {
          return (function() {
            const ref = match.slice(1, 5);
            const results = [];
            value = parseIntAuto(ref[2]);
            if (value > 65535 || value < 0) {
              throw new Error("ipaddr: address outside defined range");
            }
            results.push(parseIntAuto(ref[0]));
            results.push(parseIntAuto(ref[1]));
            results.push(value >> 8 & 255);
            results.push(value & 255);
            return results;
          })();
        } else {
          return null;
        }
      };
      ipaddr.IPv4.subnetMaskFromPrefixLength = function(prefix) {
        prefix = parseInt(prefix);
        if (Number.isNaN(prefix) || prefix < 0 || prefix > 32) {
          throw new Error("ipaddr: invalid IPv4 prefix length");
        }
        const octets = [0, 0, 0, 0];
        let j = 0;
        const filledOctetCount = Math.floor(prefix / 8);
        while (j < filledOctetCount) {
          octets[j] = 255;
          j++;
        }
        if (filledOctetCount < 4) {
          octets[filledOctetCount] = Math.pow(2, prefix % 8) - 1 << 8 - prefix % 8;
        }
        return new this(octets);
      };
      ipaddr.IPv6 = (function() {
        function IPv6(parts, zoneId) {
          let i, part;
          if (parts.length === 16) {
            this.parts = [];
            for (i = 0; i <= 14; i += 2) {
              this.parts.push(parts[i] << 8 | parts[i + 1]);
            }
          } else if (parts.length === 8) {
            this.parts = parts;
          } else {
            throw new Error("ipaddr: ipv6 part count should be 8 or 16");
          }
          for (i = 0; i < this.parts.length; i++) {
            part = this.parts[i];
            if (!(0 <= part && part <= 65535)) {
              throw new Error("ipaddr: ipv6 part should fit in 16 bits");
            }
          }
          if (zoneId) {
            this.zoneId = zoneId;
          }
        }
        IPv6.prototype.SpecialRanges = {
          // RFC4291, here and after
          unspecified: [new IPv6([0, 0, 0, 0, 0, 0, 0, 0]), 128],
          linkLocal: [new IPv6([65152, 0, 0, 0, 0, 0, 0, 0]), 10],
          multicast: [new IPv6([65280, 0, 0, 0, 0, 0, 0, 0]), 8],
          loopback: [new IPv6([0, 0, 0, 0, 0, 0, 0, 1]), 128],
          uniqueLocal: [new IPv6([64512, 0, 0, 0, 0, 0, 0, 0]), 7],
          ipv4Mapped: [new IPv6([0, 0, 0, 0, 0, 65535, 0, 0]), 96],
          // RFC3879
          deprecatedSiteLocal: [new IPv6([65216, 0, 0, 0, 0, 0, 0, 0]), 10],
          // RFC6666
          discard: [new IPv6([256, 0, 0, 0, 0, 0, 0, 0]), 64],
          // RFC6145
          rfc6145: [new IPv6([0, 0, 0, 0, 65535, 0, 0, 0]), 96],
          rfc6052: [
            // RFC6052
            [new IPv6([100, 65435, 0, 0, 0, 0, 0, 0]), 96],
            // RFC8215
            [new IPv6([100, 65435, 1, 0, 0, 0, 0, 0]), 48]
          ],
          // RFC3056
          "6to4": [new IPv6([8194, 0, 0, 0, 0, 0, 0, 0]), 16],
          // RFC6052, RFC6146
          teredo: [new IPv6([8193, 0, 0, 0, 0, 0, 0, 0]), 32],
          // RFC5180
          benchmarking: [new IPv6([8193, 2, 0, 0, 0, 0, 0, 0]), 48],
          // RFC7450
          amt: [new IPv6([8193, 3, 0, 0, 0, 0, 0, 0]), 32],
          as112v6: [
            // RFC7535
            [new IPv6([8193, 4, 274, 0, 0, 0, 0, 0]), 48],
            // RFC7534
            [new IPv6([9760, 79, 32768, 0, 0, 0, 0, 0]), 48]
          ],
          // RFC4843
          deprecatedOrchid: [new IPv6([8193, 16, 0, 0, 0, 0, 0, 0]), 28],
          // RFC7343
          orchid2: [new IPv6([8193, 32, 0, 0, 0, 0, 0, 0]), 28],
          // RFC9374
          droneRemoteIdProtocolEntityTags: [new IPv6([8193, 48, 0, 0, 0, 0, 0, 0]), 28],
          // RFC9602
          segmentRouting: [new IPv6([24320, 0, 0, 0, 0, 0, 0, 0]), 16],
          reserved: [
            // RFC3849
            [new IPv6([8193, 0, 0, 0, 0, 0, 0, 0]), 23],
            // RFC2928
            [new IPv6([8193, 3512, 0, 0, 0, 0, 0, 0]), 32],
            // RFC9637
            [new IPv6([16383, 0, 0, 0, 0, 0, 0, 0]), 20]
          ]
        };
        IPv6.prototype.isIPv4MappedAddress = function() {
          return this.range() === "ipv4Mapped";
        };
        IPv6.prototype.kind = function() {
          return "ipv6";
        };
        IPv6.prototype.match = function(other, cidrRange) {
          let ref;
          if (cidrRange === void 0) {
            ref = other;
            other = ref[0];
            cidrRange = ref[1];
          }
          if (other.kind() !== "ipv6") {
            throw new Error("ipaddr: cannot match ipv6 address with non-ipv6 one");
          }
          return matchCIDR(this.parts, other.parts, 16, cidrRange);
        };
        IPv6.prototype.prefixLengthFromSubnetMask = function() {
          let cidr = 0;
          let stop = false;
          const zerotable = {
            0: 16,
            32768: 15,
            49152: 14,
            57344: 13,
            61440: 12,
            63488: 11,
            64512: 10,
            65024: 9,
            65280: 8,
            65408: 7,
            65472: 6,
            65504: 5,
            65520: 4,
            65528: 3,
            65532: 2,
            65534: 1,
            65535: 0
          };
          let part, zeros;
          for (let i = 7; i >= 0; i -= 1) {
            part = this.parts[i];
            if (part in zerotable) {
              zeros = zerotable[part];
              if (stop && zeros !== 0) {
                return null;
              }
              if (zeros !== 16) {
                stop = true;
              }
              cidr += zeros;
            } else {
              return null;
            }
          }
          return 128 - cidr;
        };
        IPv6.prototype.range = function() {
          return ipaddr.subnetMatch(this, this.SpecialRanges);
        };
        IPv6.prototype.toByteArray = function() {
          let part;
          const bytes = [];
          const ref = this.parts;
          for (let i = 0; i < ref.length; i++) {
            part = ref[i];
            bytes.push(part >> 8);
            bytes.push(part & 255);
          }
          return bytes;
        };
        IPv6.prototype.toFixedLengthString = function() {
          const addr = (function() {
            const results = [];
            for (let i = 0; i < this.parts.length; i++) {
              results.push(padPart(this.parts[i].toString(16), 4));
            }
            return results;
          }).call(this).join(":");
          let suffix = "";
          if (this.zoneId) {
            suffix = `%${this.zoneId}`;
          }
          return addr + suffix;
        };
        IPv6.prototype.toIPv4Address = function() {
          if (!this.isIPv4MappedAddress()) {
            throw new Error("ipaddr: trying to convert a generic ipv6 address to ipv4");
          }
          const ref = this.parts.slice(-2);
          const high = ref[0];
          const low = ref[1];
          return new ipaddr.IPv4([high >> 8, high & 255, low >> 8, low & 255]);
        };
        IPv6.prototype.toNormalizedString = function() {
          const addr = (function() {
            const results = [];
            for (let i = 0; i < this.parts.length; i++) {
              results.push(this.parts[i].toString(16));
            }
            return results;
          }).call(this).join(":");
          let suffix = "";
          if (this.zoneId) {
            suffix = `%${this.zoneId}`;
          }
          return addr + suffix;
        };
        IPv6.prototype.toRFC5952String = function() {
          const regex = /((^|:)(0(:|$)){2,})/g;
          let suffix = "";
          if (this.zoneId) {
            suffix = `%${this.zoneId}`;
          }
          const normalized = this.toNormalizedString();
          const string = normalized.slice(0, normalized.length - suffix.length);
          let bestMatchIndex = 0;
          let bestMatchLength = -1;
          let bestMatchGroups = -1;
          let match;
          while (match = regex.exec(string)) {
            const groups = (match[0].match(/0/g) || []).length;
            if (groups > bestMatchGroups) {
              bestMatchGroups = groups;
              bestMatchIndex = match.index;
              bestMatchLength = match[0].length;
            }
          }
          if (bestMatchLength < 0) {
            return string + suffix;
          }
          return `${string.substring(0, bestMatchIndex)}::${string.substring(bestMatchIndex + bestMatchLength)}${suffix}`;
        };
        IPv6.prototype.toString = function() {
          return this.toRFC5952String();
        };
        return IPv6;
      })();
      ipaddr.IPv6.broadcastAddressFromCIDR = function(string) {
        try {
          const cidr = this.parseCIDR(string);
          const ipInterfaceOctets = cidr[0].toByteArray();
          const subnetMaskOctets = this.subnetMaskFromPrefixLength(cidr[1]).toByteArray();
          const octets = [];
          let i = 0;
          while (i < 16) {
            octets.push(parseInt(ipInterfaceOctets[i], 10) | parseInt(subnetMaskOctets[i], 10) ^ 255);
            i++;
          }
          return new this(octets);
        } catch (e) {
          throw new Error("ipaddr: the address does not have IPv6 CIDR format", { cause: e });
        }
      };
      ipaddr.IPv6.isIPv6 = function(string) {
        return this.parser(string) !== null;
      };
      ipaddr.IPv6.isValid = function(string) {
        if (typeof string === "string" && string.indexOf(":") === -1) {
          return false;
        }
        try {
          const addr = this.parser(string);
          new this(addr.parts, addr.zoneId);
          return true;
        } catch {
          return false;
        }
      };
      ipaddr.IPv6.isValidCIDR = function(string) {
        if (typeof string === "string" && string.indexOf(":") === -1) {
          return false;
        }
        try {
          this.parseCIDR(string);
          return true;
        } catch {
          return false;
        }
      };
      ipaddr.IPv6.networkAddressFromCIDR = function(string) {
        let cidr, i, ipInterfaceOctets, octets, subnetMaskOctets;
        try {
          cidr = this.parseCIDR(string);
          ipInterfaceOctets = cidr[0].toByteArray();
          subnetMaskOctets = this.subnetMaskFromPrefixLength(cidr[1]).toByteArray();
          octets = [];
          i = 0;
          while (i < 16) {
            octets.push(parseInt(ipInterfaceOctets[i], 10) & parseInt(subnetMaskOctets[i], 10));
            i++;
          }
          return new this(octets);
        } catch (e) {
          throw new Error("ipaddr: the address does not have IPv6 CIDR format", { cause: e });
        }
      };
      ipaddr.IPv6.parse = function(string) {
        const addr = this.parser(string);
        if (addr === null) {
          throw new Error("ipaddr: string is not formatted like an IPv6 Address");
        }
        return new this(addr.parts, addr.zoneId);
      };
      ipaddr.IPv6.parseCIDR = function(string) {
        let maskLength, match, parsed;
        if (match = string.match(/^(.+)\/(\d+)$/)) {
          maskLength = parseInt(match[2]);
          if (maskLength >= 0 && maskLength <= 128) {
            parsed = [this.parse(match[1]), maskLength];
            Object.defineProperty(parsed, "toString", {
              value: function() {
                return this.join("/");
              }
            });
            return parsed;
          }
        }
        throw new Error("ipaddr: string is not formatted like an IPv6 CIDR range");
      };
      ipaddr.IPv6.parser = function(string) {
        let addr, i, match, octet, octets, zoneId;
        if (match = string.match(ipv6Regexes.deprecatedTransitional)) {
          return this.parser(`::ffff:${match[1]}`);
        }
        if (ipv6Regexes.native.test(string)) {
          return expandIPv6(string, 8);
        }
        if (match = string.match(ipv6Regexes.transitional)) {
          zoneId = match[6] || "";
          addr = match[1];
          if (!match[1].endsWith("::")) {
            addr = addr.slice(0, -1);
          }
          addr = expandIPv6(addr + zoneId, 6);
          if (addr && addr.parts) {
            octets = [
              parseInt(match[2]),
              parseInt(match[3]),
              parseInt(match[4]),
              parseInt(match[5])
            ];
            for (i = 0; i < octets.length; i++) {
              octet = octets[i];
              if (!(0 <= octet && octet <= 255)) {
                return null;
              }
            }
            addr.parts.push(octets[0] << 8 | octets[1]);
            addr.parts.push(octets[2] << 8 | octets[3]);
            return {
              parts: addr.parts,
              zoneId: addr.zoneId
            };
          }
        }
        return null;
      };
      ipaddr.IPv6.subnetMaskFromPrefixLength = function(prefix) {
        prefix = parseInt(prefix);
        if (Number.isNaN(prefix) || prefix < 0 || prefix > 128) {
          throw new Error("ipaddr: invalid IPv6 prefix length");
        }
        const octets = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
        let j = 0;
        const filledOctetCount = Math.floor(prefix / 8);
        while (j < filledOctetCount) {
          octets[j] = 255;
          j++;
        }
        if (filledOctetCount < 16) {
          octets[filledOctetCount] = Math.pow(2, prefix % 8) - 1 << 8 - prefix % 8;
        }
        return new this(octets);
      };
      ipaddr.fromByteArray = function(bytes) {
        const length = bytes.length;
        if (length === 4) {
          return new ipaddr.IPv4(bytes);
        } else if (length === 16) {
          return new ipaddr.IPv6(bytes);
        } else {
          throw new Error("ipaddr: the binary input is neither an IPv6 nor IPv4 address");
        }
      };
      ipaddr.isValid = function(string) {
        return ipaddr.IPv6.isValid(string) || ipaddr.IPv4.isValid(string);
      };
      ipaddr.isValidCIDR = function(string) {
        return ipaddr.IPv6.isValidCIDR(string) || ipaddr.IPv4.isValidCIDR(string);
      };
      ipaddr.parse = function(string) {
        if (ipaddr.IPv6.isValid(string)) {
          return ipaddr.IPv6.parse(string);
        } else if (ipaddr.IPv4.isValid(string)) {
          return ipaddr.IPv4.parse(string);
        } else {
          throw new Error("ipaddr: the address has neither IPv6 nor IPv4 format");
        }
      };
      ipaddr.parseCIDR = function(string) {
        try {
          return ipaddr.IPv6.parseCIDR(string);
        } catch {
          try {
            return ipaddr.IPv4.parseCIDR(string);
          } catch (e) {
            throw new Error("ipaddr: the address has neither IPv6 nor IPv4 CIDR format", { cause: e });
          }
        }
      };
      ipaddr.process = function(string) {
        const addr = this.parse(string);
        if (addr.kind() === "ipv6" && addr.isIPv4MappedAddress()) {
          return addr.toIPv4Address();
        } else {
          return addr;
        }
      };
      ipaddr.subnetMatch = function(address, rangeList, defaultName) {
        let i, rangeName, rangeSubnets, subnet;
        if (defaultName === void 0 || defaultName === null) {
          defaultName = "unicast";
        }
        for (rangeName in rangeList) {
          if (Object.prototype.hasOwnProperty.call(rangeList, rangeName)) {
            rangeSubnets = rangeList[rangeName];
            if (rangeSubnets[0] && !(rangeSubnets[0] instanceof Array)) {
              rangeSubnets = [rangeSubnets];
            }
            for (i = 0; i < rangeSubnets.length; i++) {
              subnet = rangeSubnets[i];
              if (address.kind() === subnet[0].kind() && address.match.apply(address, subnet)) {
                return rangeName;
              }
            }
          }
        }
        return defaultName;
      };
      if (typeof module2 !== "undefined" && module2.exports) {
        module2.exports = ipaddr;
      } else {
        root.ipaddr = ipaddr;
      }
    })(exports2);
  }
});

// node_modules/@mercuryworkshop/wisp-js/dist/wisp-server.cjs
var require_wisp_server = __commonJS({
  "node_modules/@mercuryworkshop/wisp-js/dist/wisp-server.cjs"(exports2) {
    (() => {
      "use strict";
      var __webpack_require__ = {};
      (() => {
        __webpack_require__.d = (exports3, definition) => {
          for (var key in definition) {
            if (__webpack_require__.o(definition, key) && !__webpack_require__.o(exports3, key)) {
              Object.defineProperty(exports3, key, { enumerable: true, get: definition[key] });
            }
          }
        };
      })();
      (() => {
        __webpack_require__.o = (obj, prop) => Object.prototype.hasOwnProperty.call(obj, prop);
      })();
      (() => {
        __webpack_require__.r = (exports3) => {
          if (typeof Symbol !== "undefined" && Symbol.toStringTag) {
            Object.defineProperty(exports3, Symbol.toStringTag, { value: "Module" });
          }
          Object.defineProperty(exports3, "__esModule", { value: true });
        };
      })();
      var __webpack_exports__ = {};
      __webpack_require__.r(__webpack_exports__);
      __webpack_require__.d(__webpack_exports__, {
        extensions: () => (
          /* reexport */
          extensions_namespaceObject
        ),
        logging: () => (
          /* reexport */
          logging_namespaceObject
        ),
        packet: () => (
          /* reexport */
          packet_namespaceObject
        ),
        server: () => (
          /* reexport */
          server_namespaceObject
        )
      });
      var logging_namespaceObject = {};
      __webpack_require__.r(logging_namespaceObject);
      __webpack_require__.d(logging_namespaceObject, {
        DEBUG: () => DEBUG,
        ERROR: () => ERROR,
        INFO: () => INFO,
        NONE: () => NONE,
        WARN: () => WARN,
        debug: () => debug,
        error: () => logging_error,
        get_timestamp: () => get_timestamp,
        info: () => info,
        log: () => log,
        log_level: () => log_level,
        set_level: () => set_level,
        warn: () => warn
      });
      var packet_namespaceObject = {};
      __webpack_require__.r(packet_namespaceObject);
      __webpack_require__.d(packet_namespaceObject, {
        ClosePayload: () => ClosePayload,
        ConnectPayload: () => ConnectPayload,
        ContinuePayload: () => ContinuePayload,
        DataPayload: () => DataPayload,
        InfoPayload: () => InfoPayload,
        WispBuffer: () => WispBuffer,
        WispPacket: () => WispPacket,
        close_reasons: () => close_reasons,
        packet_classes: () => packet_classes,
        packet_types: () => packet_types,
        stream_types: () => stream_types
      });
      var extensions_namespaceObject = {};
      __webpack_require__.r(extensions_namespaceObject);
      __webpack_require__.d(extensions_namespaceObject, {
        BaseExtension: () => BaseExtension,
        MOTDExtension: () => MOTDExtension,
        PasswordAuthExtension: () => PasswordAuthExtension,
        UDPExtension: () => UDPExtension,
        extensions_map: () => extensions_map,
        parse_extensions: () => parse_extensions,
        serialize_extensions: () => serialize_extensions
      });
      var server_namespaceObject = {};
      __webpack_require__.r(server_namespaceObject);
      __webpack_require__.d(server_namespaceObject, {
        ServerConnection: () => ServerConnection,
        ServerStream: () => ServerStream,
        options: () => options,
        parse_real_ip: () => parse_real_ip,
        routeRequest: () => routeRequest
      });
      ;
      const DEBUG = 0;
      const INFO = 1;
      const WARN = 2;
      const ERROR = 3;
      const NONE = 4;
      let log_level = INFO;
      function get_timestamp() {
        let [date, time] = (/* @__PURE__ */ new Date()).toJSON().split("T");
        date = date.replaceAll("-", "/");
        time = time.split(".")[0];
        return `[${date} - ${time}]`;
      }
      function set_level(level) {
        log_level = level;
      }
      function debug(...messages) {
        if (log_level > DEBUG) return;
        console.debug(get_timestamp() + " debug:", ...messages);
      }
      function info(...messages) {
        if (log_level > INFO) return;
        console.info(get_timestamp() + " info:", ...messages);
      }
      function log(...messages) {
        if (log_level > INFO) return;
        console.log(get_timestamp() + " log:", ...messages);
      }
      function warn(...messages) {
        if (log_level > WARN) return;
        console.warn(get_timestamp() + " warn:", ...messages);
      }
      function logging_error(...messages) {
        if (log_level > ERROR) return;
        console.error(get_timestamp() + " error:", ...messages);
      }
      ;
      const text_encoder = new TextEncoder();
      const encode_text = text_encoder.encode.bind(text_encoder);
      const text_decoder = new TextDecoder();
      const decode_text = text_decoder.decode.bind(text_decoder);
      class WispBuffer {
        constructor(data) {
          if (data instanceof Uint8Array) {
            this.from_array(data);
          } else if (typeof data === "number") {
            this.from_array(new Uint8Array(data));
          } else if (typeof data === "string") {
            this.from_array(encode_text(data));
          } else {
            console.trace();
            throw "invalid data type passed to wisp buffer constructor";
          }
        }
        from_array(bytes) {
          this.size = bytes.length;
          this.bytes = bytes;
          this.view = new DataView(bytes.buffer);
        }
        concat(buffer) {
          let new_buffer = new WispBuffer(this.size + buffer.size);
          new_buffer.bytes.set(this.bytes, 0);
          new_buffer.bytes.set(buffer.bytes, this.size);
          return new_buffer;
        }
        slice(index, size) {
          let bytes_slice = this.bytes.slice(index, size);
          return new WispBuffer(bytes_slice);
        }
        get_string() {
          return text_decoder.decode(this.bytes);
        }
      }
      class WispPacket {
        static min_size = 5;
        constructor({ type, stream_id, payload, payload_bytes }) {
          this.type = type;
          this.stream_id = stream_id;
          this.payload_bytes = payload_bytes;
          this.payload = payload;
        }
        static parse(buffer) {
          return new WispPacket({
            type: buffer.view.getUint8(0),
            stream_id: buffer.view.getUint32(1, true),
            payload_bytes: buffer.slice(5)
          });
        }
        static parse_all(buffer) {
          if (buffer.size < WispPacket.min_size) {
            throw TypeError("packet too small");
          }
          let packet = WispPacket.parse(buffer);
          let payload_class = packet_classes[packet.type];
          if (typeof payload_class === "undefined") {
            throw TypeError("invalid packet type");
          }
          if (packet.payload_bytes.size < payload_class.size) {
            throw TypeError("payload too small");
          }
          packet.payload = payload_class.parse(packet.payload_bytes);
          return packet;
        }
        serialize() {
          let buffer = new WispBuffer(5);
          buffer.view.setUint8(0, this.type);
          buffer.view.setUint32(1, this.stream_id, true);
          buffer = buffer.concat(this.payload.serialize());
          return buffer;
        }
      }
      class ConnectPayload {
        static min_size = 3;
        static type = 1;
        static name = "CONNECT";
        constructor({ stream_type, port, hostname }) {
          this.stream_type = stream_type;
          this.port = port;
          this.hostname = hostname;
        }
        static parse(buffer) {
          return new ConnectPayload({
            stream_type: buffer.view.getUint8(0),
            port: buffer.view.getUint16(1, true),
            hostname: decode_text(buffer.slice(3).bytes)
          });
        }
        serialize() {
          let buffer = new WispBuffer(3);
          buffer.view.setUint8(0, this.stream_type);
          buffer.view.setUint16(1, this.port, true);
          buffer = buffer.concat(new WispBuffer(this.hostname));
          return buffer;
        }
      }
      class DataPayload {
        static min_size = 0;
        static type = 2;
        static name = "DATA";
        constructor({ data }) {
          this.data = data;
        }
        static parse(buffer) {
          return new DataPayload({
            data: buffer
          });
        }
        serialize() {
          return this.data;
        }
      }
      class ContinuePayload {
        static type = 3;
        static name = "CONTINUE";
        constructor({ buffer_remaining }) {
          this.buffer_remaining = buffer_remaining;
        }
        static parse(buffer) {
          return new ContinuePayload({
            buffer_remaining: buffer.view.getUint32(0, true)
          });
        }
        serialize() {
          let buffer = new WispBuffer(4);
          buffer.view.setUint32(0, this.buffer_remaining, true);
          return buffer;
        }
      }
      class ClosePayload {
        static min_size = 1;
        static type = 4;
        static name = "CLOSE";
        constructor({ reason }) {
          this.reason = reason;
        }
        static parse(buffer) {
          return new ClosePayload({
            reason: buffer.view.getUint8(0)
          });
        }
        serialize() {
          let buffer = new WispBuffer(1);
          buffer.view.setUint8(0, this.reason);
          return buffer;
        }
      }
      class InfoPayload {
        static min_size = 2;
        static type = 5;
        static name = "INFO";
        constructor({ major_ver, minor_ver, extensions }) {
          this.major_ver = major_ver;
          this.minor_ver = minor_ver;
          this.extensions = extensions;
        }
        static parse(buffer) {
          return new InfoPayload({
            major_ver: buffer.view.getUint8(0),
            minor_ver: buffer.view.getUint8(1),
            extensions: buffer.slice(2)
          });
        }
        serialize() {
          let buffer = new WispBuffer(2);
          buffer.view.setUint8(0, this.major_ver);
          buffer.view.setUint8(1, this.minor_ver);
          return buffer.concat(this.extensions);
        }
      }
      const packet_classes = {
        1: ConnectPayload,
        2: DataPayload,
        3: ContinuePayload,
        4: ClosePayload,
        5: InfoPayload
      };
      const packet_types = {
        CONNECT: 1,
        DATA: 2,
        CONTINUE: 3,
        CLOSE: 4,
        INFO: 5
      };
      const stream_types = {
        TCP: 1,
        UDP: 2
      };
      const close_reasons = {
        //client/server close reasons
        Unknown: 1,
        Voluntary: 2,
        NetworkError: 3,
        IncompatibleExtensions: 4,
        //server only close reasons
        InvalidInfo: 65,
        UnreachableHost: 66,
        NoResponse: 67,
        ConnRefused: 68,
        TransferTimeout: 71,
        HostBlocked: 72,
        ConnThrottled: 73,
        //client only close reasons
        ClientError: 129,
        //extension specific close reasons
        AuthBadPassword: 192,
        AuthBadSignature: 193,
        AuthMissingCredentials: 194
      };
      const options = {
        //destination hostname restrictions
        hostname_blacklist: null,
        hostname_whitelist: null,
        port_blacklist: null,
        port_whitelist: null,
        allow_direct_ip: true,
        allow_private_ips: false,
        allow_loopback_ips: false,
        //client connection restrictions
        client_ip_blacklist: null,
        //not implemented!
        client_ip_whitelist: null,
        //not implemented!
        stream_limit_per_host: -1,
        stream_limit_total: -1,
        allow_udp_streams: true,
        allow_tcp_streams: true,
        //dns options
        dns_ttl: 120,
        dns_method: "lookup",
        dns_servers: null,
        dns_result_order: "verbatim",
        //misc options
        parse_real_ip: true,
        parse_real_ip_from: ["127.0.0.1"],
        //wisp v2 options
        wisp_version: 2,
        wisp_motd: null
      };
      const external_ws_namespaceObject = require_ws();
      ;
      const external_crypto_namespaceObject = require("crypto");
      ;
      const external_node_http_namespaceObject = require("node:http");
      ;
      const external_node_net_namespaceObject = require("node:net");
      ;
      const external_node_dgram_namespaceObject = require("node:dgram");
      ;
      const promises_namespaceObject = require("node:dns/promises");
      ;
      const global_this = (
        /* unused pure expression or super */
        null
      );
      ;
      function get_conn_id() {
        return external_crypto_namespaceObject.randomUUID().split("-")[0];
      }
      class AsyncWebSocket {
        send_buffer_size = 32 * 1024 * 1024;
        constructor(ws2) {
          this.ws = ws2;
          this.connected = false;
          this.data_queue = new AsyncQueue(1);
        }
        async connect() {
          await new Promise((resolve, reject) => {
            this.ws.onopen = () => {
              this.connected = true;
              resolve();
            };
            this.ws.onmessage = (event) => {
              this.data_queue.put(event.data);
            };
            this.ws.onclose = () => {
              if (!this.connected) reject();
              else this.data_queue.close();
            };
            if (this.ws.readyState === this.ws.OPEN) {
              this.connected = true;
              resolve();
            }
          });
        }
        async recv() {
          return await this.data_queue.get();
        }
        async send(data) {
          if (data instanceof WispPacket) {
            data = data.serialize().bytes;
          }
          this.ws.send(data);
          if (this.ws.bufferedAmount <= this.send_buffer_size) {
            return;
          }
          while (true) {
            if (this.ws.bufferedAmount <= this.send_buffer_size / 2) {
              break;
            }
            await new Promise((resolve) => {
              setTimeout(resolve, 10);
            });
          }
        }
        close(code, reason) {
          this.ws.close(code, reason);
          this.data_queue.close();
        }
        get buffered_amount() {
          return this.ws.bufferedAmount;
        }
      }
      class AsyncQueue {
        constructor(max_size) {
          this.max_size = max_size;
          this.queue = [];
          this.put_callbacks = [];
          this.get_callbacks = [];
        }
        put_now(data) {
          this.queue.push(data);
          this.get_callbacks.shift()?.();
        }
        async put(data) {
          if (this.size <= this.max_size) {
            this.put_now(data);
            return;
          }
          await new Promise((resolve) => {
            this.put_callbacks.push(resolve);
          });
          this.put_now(data);
        }
        get_now() {
          this.put_callbacks.shift()?.();
          return this.queue.shift();
        }
        async get() {
          if (this.size > 0) {
            return this.get_now();
          }
          await new Promise((resolve) => {
            this.get_callbacks.push(resolve);
          });
          return this.get_now();
        }
        close() {
          this.queue = [];
          let callback;
          while (callback = this.get_callbacks.shift())
            callback();
          while (callback = this.put_callbacks.shift())
            callback();
        }
        get size() {
          return this.queue.length;
        }
      }
      ;
      const is_node = typeof process !== "undefined";
      const dns_cache = /* @__PURE__ */ new Map();
      let dns_servers = null;
      let resolver = null;
      function assert_on_node() {
        if (!is_node) {
          throw new Error("not running on node.js");
        }
      }
      function resolve4(hostname) {
        return resolver.resolve4(hostname);
      }
      function resolve6(hostname) {
        return resolver.resolve6(hostname);
      }
      async function resolve_with_fallback(resolve_first, resolve_after, hostname) {
        try {
          return (await resolve_first(hostname))[0];
        } catch {
          return (await resolve_after(hostname))[0];
        }
      }
      async function perform_lookup(hostname) {
        if (options.dns_method === "lookup") {
          let result = await promises_namespaceObject.lookup(hostname, { order: options.dns_result_order });
          return result.address;
        } else if (options.dns_method === "resolve") {
          if (!resolver) resolver = new promises_namespaceObject.Resolver();
          if (options.dns_servers !== dns_servers) {
            debug("Setting custom DNS servers to: " + options.dns_servers.join(", "));
            resolver.setServers(options.dns_servers);
            dns_servers = options.dns_servers;
          }
          if (options.dns_result_order === "verbatim" || options.dns_result_order === "ipv6first")
            return await resolve_with_fallback(resolve6, resolve4, hostname);
          else if (options.dns_result_order === "ipv4first")
            return await resolve_with_fallback(resolve4, resolve6, hostname);
          else
            throw new Error("Invalid result order. options.dns_result_order must be either 'ipv6first', 'ipv4first', or 'verbatim'.");
        } else if (typeof options.dns_method === "function") {
          return await options.dns_method(hostname);
        }
        throw new Error("Invalid DNS method. options.dns_method must either be 'lookup' or 'resolve'.");
      }
      async function lookup_ip(hostname) {
        if (!is_node) {
          return hostname;
        }
        let ip_level = external_node_net_namespaceObject.isIP(hostname);
        if (ip_level === 4 || ip_level === 6) {
          return hostname;
        }
        let now = Date.now();
        for (let [entry_hostname, cache_entry2] of dns_cache) {
          let ttl = now - cache_entry2.time;
          if (ttl > options.dns_ttl) {
            dns_cache.delete(entry_hostname);
          }
        }
        let cache_entry = dns_cache.get(hostname);
        if (cache_entry) {
          if (cache_entry.error)
            throw cache_entry.error;
          return cache_entry.address;
        }
        let address;
        try {
          address = await perform_lookup(hostname);
          debug(`Domain resolved: ${hostname} -> ${address}`);
          dns_cache.set(hostname, { time: Date.now(), address });
        } catch (e) {
          dns_cache.set(hostname, { time: Date.now(), error: e });
          throw e;
        }
        return address;
      }
      class NodeTCPSocket {
        constructor(hostname, port) {
          assert_on_node();
          this.hostname = hostname;
          this.port = port;
          this.recv_buffer_size = 128;
          this.socket = null;
          this.paused = false;
          this.connected = false;
          this.data_queue = new AsyncQueue(this.recv_buffer_size);
        }
        async connect() {
          let ip = await lookup_ip(this.hostname);
          await new Promise((resolve, reject) => {
            this.socket = new external_node_net_namespaceObject.Socket();
            this.socket.setNoDelay(true);
            this.socket.on("connect", () => {
              this.connected = true;
              resolve();
            });
            this.socket.on("data", (data) => {
              this.data_queue.put(data);
            });
            this.socket.on("close", (error) => {
              if (error && !this.connected) reject();
              else this.data_queue.close();
              this.socket = null;
            });
            this.socket.on("error", (error) => {
              warn(`tcp stream to ${this.hostname} ended with error - ${error}`);
            });
            this.socket.on("end", () => {
              if (!this.socket) return;
              this.socket.destroy();
              this.socket = null;
            });
            this.socket.connect({
              host: ip,
              port: this.port
            });
          });
        }
        async recv() {
          return await this.data_queue.get();
        }
        async send(data) {
          await new Promise((resolve) => {
            this.socket.write(data, resolve);
          });
        }
        async close() {
          if (!this.socket) return;
          this.socket.end();
          this.socket = null;
        }
        pause() {
          if (this.data_queue.size >= this.data_queue.max_size) {
            this.socket.pause();
            this.paused = true;
          }
        }
        resume() {
          if (!this.socket) return;
          if (this.paused) {
            this.socket.resume();
            this.paused = false;
          }
        }
      }
      class NodeUDPSocket {
        constructor(hostname, port) {
          assert_on_node();
          this.hostname = hostname;
          this.port = port;
          this.connected = false;
          this.recv_buffer_size = 128;
          this.data_queue = new AsyncQueue(this.recv_buffer_size);
        }
        async connect() {
          let ip = await lookup_ip(this.hostname);
          let ip_level = external_node_net_namespaceObject.isIP(ip);
          await new Promise((resolve, reject) => {
            this.socket = external_node_dgram_namespaceObject.createSocket(ip_level === 6 ? "udp6" : "udp4");
            this.socket.on("connect", () => {
              resolve();
            });
            this.socket.on("message", (data) => {
              this.data_queue.put(data);
            });
            this.socket.on("error", () => {
              if (!this.connected) reject();
              this.data_queue.close();
              this.socket = null;
            });
            this.socket.connect(this.port, ip);
          });
        }
        async recv() {
          return await this.data_queue.get();
        }
        async send(data) {
          this.socket.send(data);
        }
        async close() {
          if (!this.socket) return;
          this.socket.close();
          this.socket = null;
        }
        pause() {
        }
        resume() {
        }
      }
      ;
      const external_ipaddr_js_namespaceObject = require_ipaddr();
      ;
      class AccessDeniedError extends Error {
      }
      function check_port_range(entry, port) {
        return entry === port || entry[0] <= port && entry[1] >= port;
      }
      function check_whitelist(entries, filter) {
        let matched = false;
        for (let entry of entries) {
          if (filter(entry)) {
            matched = true;
            break;
          }
        }
        return !matched;
      }
      function check_blacklist(entries, filter) {
        for (let entry of entries) {
          if (filter(entry))
            return true;
        }
        return false;
      }
      function check_ip_range(ip, range) {
        return range.includes(ip.range());
      }
      function is_ip_blocked(ip_str) {
        if (!external_ipaddr_js_namespaceObject.isValid(ip_str))
          return false;
        let ip = external_ipaddr_js_namespaceObject.parse(ip_str);
        let loopback_ranges = ["loopback", "unspecified"];
        let private_ranges = ["broadcast", "linkLocal", "carrierGradeNat", "private", "reserved"];
        if (!options.allow_loopback_ips && check_ip_range(ip, loopback_ranges))
          return true;
        if (!options.allow_private_ips && check_ip_range(ip, private_ranges))
          return true;
        return false;
      }
      async function is_stream_allowed(connection, type, hostname, port) {
        if (!options.allow_tcp_streams && type === stream_types.TCP)
          return close_reasons.HostBlocked;
        if (!options.allow_udp_streams && type === stream_types.UDP)
          return close_reasons.HostBlocked;
        if (options.hostname_whitelist) {
          if (check_whitelist(options.hostname_whitelist, (entry) => entry.test(hostname)))
            return close_reasons.HostBlocked;
        } else if (options.hostname_blacklist) {
          if (check_blacklist(options.hostname_blacklist, (entry) => entry.test(hostname)))
            return close_reasons.HostBlocked;
        }
        if (options.port_whitelist) {
          if (check_whitelist(options.port_whitelist, (entry) => check_port_range(entry, port)))
            return close_reasons.HostBlocked;
        } else if (options.port_blacklist) {
          if (check_blacklist(options.port_blacklist, (entry) => check_port_range(entry, port)))
            return close_reasons.HostBlocked;
        }
        let ip_str = hostname;
        if (external_ipaddr_js_namespaceObject.isValid(hostname)) {
          if (!options.allow_direct_ip)
            return close_reasons.HostBlocked;
        } else {
          try {
            ip_str = await lookup_ip(hostname);
          } catch {
          }
        }
        if (is_ip_blocked(ip_str))
          return close_reasons.HostBlocked;
        if (!connection)
          return 0;
        if (options.stream_limit_total !== -1 && Object.keys(connection.streams).length >= options.stream_limit_total)
          return close_reasons.ConnThrottled;
        if (options.stream_limit_per_host !== -1) {
          let streams_per_host = 0;
          for (let stream of connection.streams) {
            if (stream.socket.hostname === hostname) {
              streams_per_host++;
            }
          }
          if (streams_per_host >= options.stream_limit_per_host)
            return close_reasons.ConnThrottled;
        }
        return 0;
      }
      ;
      class EmptyPayload {
        constructor() {
        }
        static parse() {
          return new EmptyPayload();
        }
        serialize() {
          return new WispBuffer(0);
        }
      }
      class BaseExtension {
        static id = 0;
        static name = "";
        static Server = EmptyPayload;
        static Client = EmptyPayload;
        constructor({ server_config, client_config } = {}) {
          this.id = this.constructor.id;
          this.name = this.constructor.name;
          if (server_config)
            this.payload = new this.constructor.Server(server_config);
          else if (client_config)
            this.payload = new this.constructor.Client(client_config);
        }
        static parse(ext_class, buffer, role) {
          let extension = new ext_class({});
          if (role === "client")
            extension.payload = ext_class.Client.parse(buffer.slice(5));
          else if (role === "server")
            extension.payload = ext_class.Server.parse(buffer.slice(5));
          else
            throw TypeError("invalid role");
          return extension;
        }
        serialize() {
          let buffer = new WispBuffer(5);
          let payload_buffer = this.payload.serialize();
          buffer.view.setInt8(0, this.constructor.id);
          buffer.view.setUint32(1, payload_buffer.size, true);
          return buffer.concat(payload_buffer);
        }
      }
      class UDPExtension extends BaseExtension {
        static id = 1;
        static name = "UDP";
      }
      class PasswordAuthExtension extends BaseExtension {
        static id = 2;
        static name = "Password Authentication";
        static Server = class {
          constructor({ required = 1 }) {
            this.required = required ? 1 : 0;
          }
          static parse(buffer) {
            return new PasswordAuthExtension.Server({
              required: buffer.view.getUint8(0)
            });
          }
          serialize() {
            let buffer = new WispBuffer(1);
            buffer.view.setUint8(0, this.required);
            return buffer;
          }
        };
        static Client = class {
          constructor({ username, password }) {
            this.username = username;
            this.password = password;
          }
          static parse(buffer) {
            let username_len = buffer.view.getUint8(0);
            let password_len = buffer.view.getUint16(1, true);
            let password_index = username_len + 3;
            return new PasswordAuthExtension.Client({
              username: buffer.slice(3, username_len).get_string(),
              password: buffer.slice(password_index, password_len).get_string()
            });
          }
          serialize() {
            let username_buffer = new WispBuffer(this.username);
            let password_buffer = new WispBuffer(this.password);
            let buffer = new WispBuffer(3);
            buffer.view.setUint8(0, username_buffer.size);
            buffer.view.setUint16(1, password_buffer.size, true);
            return buffer.concat(username_buffer).concat(password_buffer);
          }
        };
      }
      class MOTDExtension extends BaseExtension {
        static id = 4;
        static name = "Server MOTD";
        static Server = class {
          constructor({ message }) {
            this.message = message;
          }
          static parse(buffer) {
            return new MOTDExtension.Server({
              message: buffer.get_string()
            });
          }
          serialize() {
            return new WispBuffer(this.message);
          }
        };
        static Client = EmptyPayload;
      }
      function parse_extensions(payload_buffer, valid_extensions, role) {
        let index = 0;
        let parsed_extensions = [];
        while (payload_buffer.size) {
          let ext_id = payload_buffer.view.getUint8(index);
          let ext_len = payload_buffer.view.getUint32(index + 1, true);
          let ext_payload = payload_buffer.slice(0, 5 + ext_len);
          let ext_class;
          for (let extension of valid_extensions) {
            if (extension.id !== ext_id)
              continue;
            ext_class = extension.constructor;
            break;
          }
          if (ext_class) {
            let ext_parsed = BaseExtension.parse(ext_class, ext_payload, role);
            parsed_extensions.push(ext_parsed);
          }
          payload_buffer = payload_buffer.slice(5 + ext_len);
        }
        return parsed_extensions;
      }
      function serialize_extensions(extensions) {
        {
          let ext_buffer = new WispBuffer(0);
          for (let extension of extensions) {
            ext_buffer = ext_buffer.concat(extension.serialize());
          }
          return ext_buffer;
        }
      }
      const extensions_map = {
        1: UDPExtension,
        2: PasswordAuthExtension,
        4: MOTDExtension
      };
      class HandshakeError extends Error {
      }
      class ServerStream {
        static buffer_size = 128;
        constructor(stream_id, conn, socket) {
          this.stream_id = stream_id;
          this.conn = conn;
          this.socket = socket;
          this.send_buffer = new AsyncQueue(ServerStream.buffer_size);
          this.packets_sent = 0;
        }
        async setup() {
          await this.socket.connect();
          this.tcp_to_ws().catch((error) => {
            logging_error(`(${this.conn.conn_id}) a tcp/udp to ws task encountered an error - ${error}`);
            this.close();
          });
          this.ws_to_tcp().catch((error) => {
            logging_error(`(${this.conn.conn_id}) a ws to tcp/udp task encountered an error - ${error}`);
            this.close();
          });
        }
        async tcp_to_ws() {
          while (true) {
            let data = await this.socket.recv();
            if (data == null) {
              break;
            }
            this.socket.pause();
            let packet = new WispPacket({
              type: DataPayload.type,
              stream_id: this.stream_id,
              payload: new DataPayload({
                data: new WispBuffer(new Uint8Array(data))
              })
            });
            await this.conn.ws.send(packet);
            this.socket.resume();
          }
          await this.conn.close_stream(this.stream_id, close_reasons.Voluntary);
        }
        async ws_to_tcp() {
          while (true) {
            let data = await this.send_buffer.get();
            if (data == null) {
              break;
            }
            await this.socket.send(data);
            this.packets_sent++;
            if (this.packets_sent % (ServerStream.buffer_size / 2) !== 0) {
              continue;
            }
            let packet = new WispPacket({
              type: ContinuePayload.type,
              stream_id: this.stream_id,
              payload: new ContinuePayload({
                buffer_remaining: ServerStream.buffer_size - this.send_buffer.size
              })
            });
            this.conn.ws.send(packet);
          }
          await this.close();
        }
        async close(reason = null) {
          this.send_buffer.close();
          this.socket.close();
          if (reason == null) return;
          let packet = new WispPacket({
            type: ClosePayload.type,
            stream_id: this.stream_id,
            payload: new ClosePayload({
              reason
            })
          });
          await this.conn.ws.send(packet);
        }
        async put_data(data) {
          await this.send_buffer.put(data);
        }
      }
      class ServerConnection {
        constructor(ws2, path2, { TCPSocket, UDPSocket, ping_interval, wisp_version, wisp_extensions } = {}) {
          this.ws = new AsyncWebSocket(ws2);
          this.path = path2;
          this.TCPSocket = TCPSocket || NodeTCPSocket;
          this.UDPSocket = UDPSocket || NodeUDPSocket;
          this.ping_interval = ping_interval || 30;
          this.wisp_version = wisp_version || options.wisp_version;
          this.wisp_extensions = wisp_extensions || null;
          this.ping_task = null;
          this.streams = {};
          this.conn_id = get_conn_id();
          this.server_exts = {};
          this.client_exts = {};
          if (this.wisp_version === 2 && this.wisp_extensions === null) {
            this.add_extensions();
          }
        }
        add_extensions() {
          this.wisp_extensions = [];
          if (options.allow_udp_streams)
            this.wisp_extensions.push(new UDPExtension({ server_config: {} }));
          if (options.wisp_motd)
            this.wisp_extensions.push(new MOTDExtension({ server_config: {
              message: options.wisp_motd
            } }));
        }
        async setup() {
          info(`setting up new wisp v${this.wisp_version} connection with id ${this.conn_id}`);
          await this.ws.connect();
          if (this.wisp_version == 2) {
            await this.setup_wisp_v2();
          }
          let continue_packet = new WispPacket({
            type: ContinuePayload.type,
            stream_id: 0,
            payload: new ContinuePayload({
              buffer_remaining: ServerStream.buffer_size
            })
          });
          this.ws.send(continue_packet);
          if (typeof this.ws.ws.ping === "function") {
            this.ping_task = setInterval(() => {
              debug(`(${this.conn_id}) sending websocket ping`);
              this.ws.ws.ping();
            }, this.ping_interval * 1e3);
          }
        }
        async setup_wisp_v2() {
          let ext_buffer = serialize_extensions(this.wisp_extensions);
          let info_packet = new WispPacket({
            type: InfoPayload.type,
            stream_id: 0,
            payload: new InfoPayload({
              major_ver: this.wisp_version,
              minor_ver: 0,
              extensions: ext_buffer
            })
          });
          this.ws.send(info_packet);
          let data = await this.ws.recv();
          if (data == null) {
            warn(`(${this.conn_id}) handshake error: ws closed before handshake complete`);
            await this.cleanup();
            throw new HandshakeError();
          }
          let buffer = new WispBuffer(new Uint8Array(data));
          let packet = WispPacket.parse_all(buffer);
          if (packet.type !== InfoPayload.type) {
            warn(`(${this.conn_id}) handshake error: unexpected packet of type ${packet.type}`);
            await this.cleanup();
            throw new HandshakeError();
          }
          let client_extensions = parse_extensions(packet.payload.extensions, this.wisp_extensions, "client");
          for (let client_ext of client_extensions) {
            for (let server_ext of this.wisp_extensions) {
              if (server_ext.id === client_ext.id) {
                this.server_exts[server_ext.id] = server_ext;
                this.client_exts[client_ext.id] = client_ext;
              }
            }
          }
        }
        create_stream(stream_id, type, hostname, port) {
          let SocketImpl = type === stream_types.TCP ? this.TCPSocket : this.UDPSocket;
          let socket = new SocketImpl(hostname, port);
          let stream = new ServerStream(stream_id, this, socket);
          this.streams[stream_id] = stream;
          (async () => {
            let close_reason = await is_stream_allowed(this, type, hostname, port);
            if (close_reason) {
              warn(`(${this.conn_id}) refusing to create a stream to ${hostname}:${port}`);
              await this.close_stream(stream_id, close_reason, true);
              return;
            }
            try {
              await stream.setup();
            } catch (error) {
              warn(`(${this.conn_id}) creating a stream to ${hostname}:${port} failed - ${error}`);
              await this.close_stream(stream_id, close_reasons.NetworkError);
            }
          })();
        }
        async close_stream(stream_id, reason = null, quiet = false) {
          let stream = this.streams[stream_id];
          if (stream == null) {
            return;
          }
          if (reason && !quiet) {
            info(`(${this.conn_id}) closing stream to ${stream.socket.hostname} for reason ${reason}`);
          }
          await stream.close(reason);
          delete this.streams[stream_id];
        }
        route_packet(buffer) {
          let packet = WispPacket.parse_all(buffer);
          let stream = this.streams[packet.stream_id];
          if (stream == null && packet.type == DataPayload.type) {
            warn(`(${this.conn_id}) received a DATA packet for a stream which doesn't exist`);
            return;
          }
          if (packet.type === ConnectPayload.type) {
            let type_info = packet.payload.stream_type === stream_types.TCP ? "TCP" : "UDP";
            info(`(${this.conn_id}) opening new ${type_info} stream to ${packet.payload.hostname}:${packet.payload.port}`);
            this.create_stream(
              packet.stream_id,
              packet.payload.stream_type,
              packet.payload.hostname.trim(),
              packet.payload.port
            );
          } else if (packet.type === DataPayload.type) {
            stream.put_data(packet.payload.data.bytes);
          } else if (packet.type == ContinuePayload.type) {
            warn(`(${this.conn_id}) client sent a CONTINUE packet, this should never be possible`);
          } else if (packet.type == ClosePayload.type) {
            this.close_stream(packet.stream_id, packet.reason);
          }
        }
        async run() {
          while (true) {
            let data;
            data = await this.ws.recv();
            if (data == null) {
              break;
            }
            if (typeof data === "string") {
              warn(`(${this.conn_id}) routing a packet failed - unexpected ws text frame`);
              continue;
            }
            try {
              this.route_packet(new WispBuffer(new Uint8Array(data)));
            } catch (error) {
              warn(`(${this.conn_id}) routing a packet failed - ${error}`);
            }
          }
          await this.cleanup();
        }
        async cleanup() {
          for (let stream_id of Object.keys(this.streams)) {
            await this.close_stream(stream_id);
          }
          clearInterval(this.ping_task);
          info(`(${this.conn_id}) wisp connection closed`);
          this.ws.close();
        }
      }
      ;
      class WSProxyConnection {
        constructor(ws2, path2) {
          let [hostname, port] = path2.split("/").pop().split(":");
          this.hostname = hostname.trim();
          this.port = parseInt(port);
          this.ws = new AsyncWebSocket(ws2);
        }
        async setup() {
          await this.ws.connect();
          let err_code = await is_stream_allowed(null, stream_types.TCP, this.hostname, this.port);
          if (err_code !== 0) {
            info(`Refusing to create a wsproxy connection to ${this.hostname}:${this.port}`);
            this.ws.close();
            throw new AccessDeniedError();
          }
          this.socket = new NodeTCPSocket(this.hostname, this.port);
          await this.socket.connect();
          this.tcp_to_ws().catch((error) => {
            logging_error(`a tcp to ws task (wsproxy) encountered an error - ${error}`);
          });
          this.ws_to_tcp().catch((error) => {
            logging_error(`a ws to tcp task (wsproxy) encountered an error - ${error}`);
          });
        }
        async tcp_to_ws() {
          while (true) {
            let data = await this.socket.recv();
            if (data == null) {
              break;
            }
            this.socket.pause();
            await this.ws.send(data);
            this.socket.resume();
          }
          await this.ws.close();
        }
        async ws_to_tcp() {
          while (true) {
            let data;
            data = await this.ws.recv();
            if (data == null) {
              break;
            }
            await this.socket.send(data);
          }
          await this.socket.close();
        }
      }
      ;
      let ws_server = null;
      if (is_node) {
        ws_server = new external_ws_namespaceObject.WebSocketServer({ noServer: true });
      }
      function parse_real_ip(headers, client_ip) {
        if (options.parse_real_ip && options.parse_real_ip_from.includes(client_ip)) {
          if (headers["x-forwarded-for"]) {
            return headers["x-forwarded-for"].split(",")[0].trim();
          } else if (headers["x-real-ip"]) {
            return headers["x-real-ip"];
          }
        }
        return client_ip;
      }
      function routeRequest(request, socket, head, conn_options = {}) {
        assert_on_node();
        if (request.headers["sec-websocket-protocol"] && options.wisp_version === 2)
          conn_options.wisp_version = 2;
        else
          conn_options.wisp_version = 1;
        if (request instanceof external_node_http_namespaceObject.IncomingMessage) {
          ws_server.handleUpgrade(request, socket, head, (ws2) => {
            create_connection(ws2, request.url, request, conn_options);
          });
        } else if (request instanceof external_ws_namespaceObject.WebSocket) {
          create_connection(ws, "/", {}), conn_options;
        }
      }
      async function create_connection(ws2, path2, request, conn_options) {
        ws2.binaryType = "arraybuffer";
        let client_ip = request.socket.address().address;
        let real_ip = parse_real_ip(request.headers, client_ip);
        let origin = request.headers["origin"];
        info(`new connection on ${path2} from ${real_ip} (origin: ${origin})`);
        try {
          if (path2.endsWith("/")) {
            let wisp_conn = new ServerConnection(ws2, path2, conn_options);
            await wisp_conn.setup();
            await wisp_conn.run();
          } else {
            let wsproxy = new WSProxyConnection(ws2, path2, conn_options);
            await wsproxy.setup();
          }
        } catch (error) {
          ws2.close();
          if (error instanceof HandshakeError) return;
          if (error instanceof AccessDeniedError) return;
          logging_error("Uncaught server error:\n" + (error.stack || error));
        }
      }
      ;
      ;
      var __webpack_export_target__ = exports2;
      for (var __webpack_i__ in __webpack_exports__) __webpack_export_target__[__webpack_i__] = __webpack_exports__[__webpack_i__];
      if (__webpack_exports__.__esModule) Object.defineProperty(__webpack_export_target__, "__esModule", { value: true });
    })();
  }
});

// src/server.cjs
var http = require("node:http");
var fs = require("node:fs");
var path = require("node:path");
var { server: wisp } = require_wisp_server();
var apiCache = /* @__PURE__ */ new Map();
var API_TTL = 10 * 60 * 1e3;
function cacheGet(key) {
  const hit = apiCache.get(key);
  if (hit && Date.now() - hit.at < API_TTL) return hit.data;
  return null;
}
function cacheSet(key, data) {
  apiCache.set(key, { at: Date.now(), data });
  if (apiCache.size > 400) {
    const oldest = apiCache.keys().next().value;
    apiCache.delete(oldest);
  }
}
async function fetchJson(urlStr, timeoutMs = 12e3) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(urlStr, {
      signal: ctrl.signal,
      headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" }
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
async function musicSearch(q) {
  const key = "it:" + q.toLowerCase();
  const hit = cacheGet(key);
  if (hit) return hit;
  const url = "https://itunes.apple.com/search?media=music&entity=song&limit=60&term=" + encodeURIComponent(q);
  const data = await fetchJson(url);
  const out = { results: [] };
  if (data && Array.isArray(data.results)) {
    out.results = data.results.filter((r) => r.trackName && (r.previewUrl || r.trackViewUrl)).map((r) => ({
      id: "it" + r.trackId,
      title: r.trackName,
      artist: r.artistName || "",
      album: r.collectionName || "",
      art: (r.artworkUrl100 || "").replace("100x100", "400x400"),
      preview: r.previewUrl || "",
      duration: r.trackTimeMillis ? Math.round(r.trackTimeMillis / 1e3) : 0,
      year: r.releaseDate ? String(r.releaseDate).slice(0, 4) : "",
      genre: r.primaryGenreName || ""
    }));
  }
  cacheSet(key, out);
  return out;
}
async function appleChart() {
  const key = "chart:top";
  const hit = cacheGet(key);
  if (hit) return hit;
  const out = { results: [] };
  try {
    const data = await fetchJson(
      "https://rss.applemarketingtools.com/api/v2/us/music/most-played/30/songs.json",
      9e3
    );
    if (data && data.feed && Array.isArray(data.feed.results)) {
      out.results = data.feed.results
        .filter((r) => r.name && r.artistName)
        .map((r, i) => ({
          id: "rss" + (r.id || i),
          title: r.name,
          artist: r.artistName,
          album: "",
          art: String(r.artworkUrl100 || "").replace("100x100", "400x400"),
          preview: "",
          duration: 0,
          year: "",
          genre: "Top Hit"
        }));
    }
  } catch {}
  cacheSet(key, out);
  return out;
}
async function musicHome() {
  const key = "home:rows:v1";
  const hit = cacheGet(key);
  if (hit) return hit;
  const defs = [
    { name: "Pop", term: "pop hits" },
    { name: "Hip-Hop", term: "hip hop hits" },
    { name: "Indie", term: "indie hits" },
    { name: "R&B", term: "r&b soul hits" },
    { name: "Rock", term: "rock anthems" },
    { name: "Electronic", term: "edm dance hits" },
    { name: "Latin", term: "latin hits" },
    { name: "Throwback", term: "2000s throwback hits" }
  ];
  const rows = [];
  const chart = await appleChart();
  if (chart.results.length) rows.push({ name: "Top Hits", tracks: chart.results.slice(0, 16) });
  const settled = await Promise.all(
    defs.map(async (d) => {
      try {
        const r = await musicSearch(d.term);
        return r.results.length ? { name: d.name, tracks: r.results.slice(0, 16) } : null;
      } catch {
        return null;
      }
    })
  );
  for (const s of settled) if (s) rows.push(s);
  if (!rows.length) {
    const fb = await musicSearch("top hits");
    if (fb.results.length) rows.push({ name: "Top Hits", tracks: fb.results.slice(0, 16) });
  }
  const out = { rows };
  cacheSet(key, out);
  return out;
}
async function ytSearch(q) {
  const key = "yt:" + q.toLowerCase();
  const hit = cacheGet(key);
  if (hit) return hit;
  const out = { results: [] };
  try {
    const url = "https://www.youtube.com/results?sp=EgIQAQ%3D%3D&search_query=" + encodeURIComponent(q);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 12e3);
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
        "Accept-Language": "en-US,en;q=0.9"
      }
    });
    clearTimeout(timer);
    const html = await res.text();
    const m = html.match(/ytInitialData\s*=\s*(\{.+?\});</s);
    if (m) {
      try {
        const data = JSON.parse(m[1]);
        const walk = (node, acc2) => {
          if (!node || typeof node !== "object") return;
          if (Array.isArray(node)) {
            for (const x of node) walk(x, acc2);
            return;
          }
          if (node.videoRenderer) {
            const v = node.videoRenderer;
            const id = v.videoId;
            const title = v.title && v.title.runs ? v.title.runs.map((r) => r.text).join("") : v.title && v.title.simpleText ? v.title.simpleText : "";
            const ch = v.ownerText && v.ownerText.runs ? v.ownerText.runs.map((r) => r.text).join("") : "";
            if (id && title) acc2.push({ id, title, channel: ch });
          }
          for (const k of Object.keys(node)) walk(node[k], acc2);
        };
        const acc = [];
        walk(data, acc);
        out.results = acc.slice(0, 8);
      } catch {
      }
    }
    if (!out.results.length) {
      const seen = /* @__PURE__ */ new Set();
      for (const mm of html.matchAll(/"videoId":"([a-zA-Z0-9_-]{11})"/g)) {
        if (!seen.has(mm[1])) {
          seen.add(mm[1]);
          out.results.push({ id: mm[1], title: "", channel: "" });
        }
        if (seen.size >= 8) break;
      }
    }
  } catch {
  }
  cacheSet(key, out);
  return out;
}
async function fetchBuffer(urlStr, timeoutMs = 15000, headers) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(urlStr, {
      signal: ctrl.signal,
      redirect: "follow",
      headers: Object.assign(
        { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36" },
        headers || {}
      )
    });
    const buf = Buffer.from(await res.arrayBuffer());
    return { status: res.status, contentType: res.headers.get("content-type") || "", buf };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
/* ---- cinemeta (stremio's free movie/tv metadata, no api key) ---- */
async function cinemeta(suffix) {
  const key = "cm:" + suffix;
  const hit = cacheGet(key);
  if (hit) return hit;
  const got = await fetchBuffer("https://v3-cinemeta.strem.io/" + suffix, 12000);
  let out = null;
  if (got && got.status === 200) {
    try {
      out = JSON.parse(got.buf.toString("utf8"));
    } catch {
    }
  }
  cacheSet(key, out || { __miss: true });
  return out;
}
/* ---- parcoil game relay: /g/<root>/<file> ------------------------
 * pulls html5 game files from the shared games cdn, fixes the base
 * href so relative assets resolve, and always serves the right mime */
async function serveGameProxy(res, sub) {
  const clean = sub.replace(/^\/+/, "").replace(/\\/g, "/");
  if (!clean || clean.includes("..")) {
    res.writeHead(400, { "Content-Type": "text/plain" });
    res.end("bad request");
    return;
  }
  const target = "https://gms.parcoil.com/" + clean.split("/").map(encodeURIComponent).join("/");
  const got = await fetchBuffer(target, 20000);
  if (!got || got.status !== 200 || !got.buf.length) {
    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("game file not found");
    return;
  }
  const dot = clean.lastIndexOf(".");
  const ext = dot >= 0 ? clean.slice(dot).toLowerCase() : "";
  let ct = got.contentType || MIME[ext] || "application/octet-stream";
  if (ext === ".html" || ct.startsWith("text/html")) {
    let html = got.buf.toString("utf8");
    const base = "https://gms.parcoil.com/" + clean.split("/").slice(0, -1).map(encodeURIComponent).join("/") + "/";
    const tag = '<base href="' + base + '">';
    if (/<head[^>]*>/i.test(html)) html = html.replace(/<head[^>]*>/i, (m) => m + tag);
    else html = tag + html;
    const body = Buffer.from(html, "utf8");
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
      "Content-Length": body.length
    });
    res.end(body);
    return;
  }
  res.writeHead(200, {
    "Content-Type": ct,
    "Cache-Control": "public, max-age=86400",
    "Content-Length": got.buf.length
  });
  res.end(got.buf);
}
function sendJson(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-cache",
    "Content-Length": Buffer.byteLength(body)
  });
  res.end(body);
}
/* ================= xeno accounts + chatroom (zero-dependency) ================= */
const crypto = require("crypto");
const DATA_DIR = path.join(__dirname, "data");
const USERS_FILE = path.join(DATA_DIR, "users.json");
const SESSIONS_FILE = path.join(DATA_DIR, "sessions.json");
const MESSAGES_FILE = path.join(DATA_DIR, "messages.json");
const BANS_FILE = path.join(DATA_DIR, "bans.json");
try { fs.mkdirSync(DATA_DIR, { recursive: true }); } catch {}

function loadJsonFile(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}
function saveJsonFile(file, obj) {
  try {
    const tmp = file + ".tmp";
    /* pretty-printed so the owner can actually read/edit the data files */
    fs.writeFileSync(tmp, JSON.stringify(obj, null, 2));
    fs.renameSync(tmp, file);
  } catch (e) {
    console.error("xeno: data save failed", file, e.message);
  }
}

var xenoUsers = loadJsonFile(USERS_FILE, {});
var xenoSessions = loadJsonFile(SESSIONS_FILE, {});
var xenoMsgData = loadJsonFile(MESSAGES_FILE, { seq: 0, msgs: [] });
var xenoBans = loadJsonFile(BANS_FILE, {});

/* make sure every saved-data file physically exists from first launch,
   so it's obvious where accounts / messages / bans live */
(function ensureDataFiles() {
  if (!fs.existsSync(USERS_FILE)) saveJsonFile(USERS_FILE, xenoUsers);
  if (!fs.existsSync(SESSIONS_FILE)) saveJsonFile(SESSIONS_FILE, xenoSessions);
  if (!fs.existsSync(MESSAGES_FILE)) saveJsonFile(MESSAGES_FILE, xenoMsgData);
  if (!fs.existsSync(BANS_FILE)) saveJsonFile(BANS_FILE, xenoBans);
})();

var xenoSaveTimer = null;
function xenoSave() {
  if (xenoSaveTimer) return;
  xenoSaveTimer = setTimeout(() => {
    xenoSaveTimer = null;
    saveJsonFile(USERS_FILE, xenoUsers);
    saveJsonFile(SESSIONS_FILE, xenoSessions);
    saveJsonFile(MESSAGES_FILE, xenoMsgData);
    saveJsonFile(BANS_FILE, xenoBans);
  }, 400);
}
/* prune stale sessions (>45 days) on boot */
(function () {
  const cut = Date.now() - 45 * 864e5;
  let n = 0;
  for (const t in xenoSessions) {
    if (!xenoSessions[t] || (xenoSessions[t].created || 0) < cut) {
      delete xenoSessions[t];
      n++;
    }
  }
  if (n) xenoSave();
})();


function reply(res, code, obj) {
  sendJson(res, code, obj);
  return true;
}

function hashPassword(pw, salt) {
  return crypto.scryptSync(String(pw), salt, 32).toString("hex");
}
function newToken() {
  return crypto.randomBytes(32).toString("hex");
}
function cleanText(s, max) {
  return String(s == null ? "" : s)
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "")
    .trim()
    .slice(0, max);
}
function validDataUrl(s, maxBytes) {
  if (typeof s !== "string" || !s || s.length > maxBytes) return null;
  const m = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/.exec(s);
  return m ? s : null;
}
function publicUser(rec) {
  if (!rec) return null;
  return {
    username: rec.u,
    display: rec.display || rec.u,
    bio: rec.bio || "",
    favGames: rec.favGames || "",
    hobbies: rec.hobbies || "",
    pfp: rec.pfp || "",
    bg: rec.bg || "",
    bgStyle: rec.bgStyle || "",
    tag: rec.tag || "member",
    created: rec.created || 0,
  };
}
function userByToken(tok) {
  if (!tok) return null;
  const ses = xenoSessions[tok];
  if (!ses) return null;
  return xenoUsers[ses.user] || null;
}

/* ---- identity guard: the name "xeno" belongs to the owner, period ---- */
const OWNER_NAME = "xeno";
function normName(s) {
  return String(s == null ? "" : s).toLowerCase().replace(/[^a-z0-9]/g, "");
}
function claimsOwnerName(s) {
  return normName(s) === OWNER_NAME;
}
function displayTakenByOther(display, selfLower) {
  const n = normName(display);
  if (!n) return false;
  for (const k in xenoUsers) {
    if (k === selfLower) continue;
    const rec = xenoUsers[k];
    if (normName(rec.display || rec.u) === n || k === n) return true;
  }
  return false;
}

/* ---- bans ---- */
function getBan(lower) {
  const b = xenoBans[lower];
  return b && b.reason ? b : null;
}
function banInfo(b) {
  return { reason: b.reason || "rule violation", note: b.note || "", by: b.by || "xeno", ts: b.ts || 0 };
}
function killSessions(lower) {
  for (const t in xenoSessions) {
    if (xenoSessions[t].user === lower) delete xenoSessions[t];
  }
}
function kickBannedClient(lower, info) {
  for (const c of sseClients) {
    if (c.authed && c.user && c.user.lower === lower) {
      sseWrite(c, "banned", info);
      try { c.res.end(); } catch {}
      sseClients.delete(c);
    }
  }
}

/* ---- system messages (rendered as server events in chat) ---- */
function pushSystem(text) {
  const msg = {
    id: ++xenoMsgData.seq,
    uid: "system",
    name: "xeno",
    tag: "system",
    pfp: "",
    text,
    ts: Date.now(),
    sys: true,
  };
  xenoMsgData.msgs.push(msg);
  if (xenoMsgData.msgs.length > 300) xenoMsgData.msgs = xenoMsgData.msgs.slice(-300);
  xenoSave();
  broadcastMsg(msg);
  return msg;
}

/* ---- typing indicators ---- */
var lastTyping = new Map();
function broadcastTyping(user) {
  for (const c of sseClients)
    sseWrite(c, "typing", { uid: user.lower, name: user.display || user.u });
}

/* ---- SSE live clients ---- */
var sseClients = new Set();
function sseWrite(client, event, data) {
  try {
    client.res.write("event: " + event + "\ndata: " + JSON.stringify(data) + "\n\n");
  } catch {}
}
function presenceList() {
  return [...sseClients]
    .filter((c) => c.authed)
    .map((c) => ({
      username: c.user.u,
      display: c.user.display || c.user.u,
      pfp: c.user.pfp || "",
      tag: c.user.tag || "member",
    }));
}
function broadcastPresence() {
  const list = presenceList();
  for (const c of sseClients) sseWrite(c, "presence", { online: list });
}
function broadcastMsg(msg) {
  for (const c of sseClients) sseWrite(c, "msg", msg);
}
function broadcastDel(id) {
  for (const c of sseClients) sseWrite(c, "del", { id });
}
setInterval(() => {
  for (const c of sseClients) {
    try {
      c.res.write(":hb\n\n");
    } catch {}
  }
}, 25000).unref();

/* per-user send throttle */
var lastSend = new Map();
function pushMessage(user, text) {
  const now = Date.now();
  const last = lastSend.get(user.lower) || 0;
  if (now - last < 350) return null;
  lastSend.set(user.lower, now);
  const msg = {
    id: ++xenoMsgData.seq,
    uid: user.lower,
    name: user.display || user.u,
    tag: user.tag || "member",
    pfp: user.pfp || "",
    text,
    ts: now,
  };
  xenoMsgData.msgs.push(msg);
  if (xenoMsgData.msgs.length > 300) xenoMsgData.msgs = xenoMsgData.msgs.slice(-300);
  xenoSave();
  broadcastMsg(msg);
  return msg;
}

function readJsonBody(req) {
  return new Promise((resolve) => {
    let buf = "";
    let over = false;
    req.on("data", (c) => {
      buf += c;
      if (buf.length > 1200000) {
        over = true;
        try { req.destroy(); } catch {}
      }
    });
    req.on("end", () => {
      if (over) return resolve(null);
      try {
        resolve(JSON.parse(buf || "{}"));
      } catch {
        resolve(null);
      }
    });
    req.on("error", () => resolve(null));
  });
}

async function handleAccountApi(urlPath, req, res, sp) {
  /* ---------- auth ---------- */
  if (urlPath === "/api/auth/signup" && req.method === "POST") {
    const body = await readJsonBody(req);
    if (!body) return reply(res, 400, { error: "bad request" });
    const username = cleanText(body.username, 20);
    const password = String(body.password || "");
    const email = cleanText(body.email, 120);
    if (!/^[a-zA-Z0-9_]{3,20}$/.test(username))
      return reply(res, 400, { error: "username must be 3-20 letters, numbers or _" });
    if (password.length < 4 || password.length > 128)
      return reply(res, 400, { error: "password must be at least 4 characters" });
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      return reply(res, 400, { error: "that email doesn't look right" });
    const lower = username.toLowerCase();
    if (xenoUsers[lower])
      return reply(res, 409, { error: "that username is taken" });
    if (claimsOwnerName(username) && Object.keys(xenoUsers).length > 0)
      return reply(res, 403, { error: "sorry, you can't impersonate xeno", impersonation: true });
    if (displayTakenByOther(username, lower))
      return reply(res, 409, { error: "that display name is already taken" });
    const salt = crypto.randomBytes(16).toString("hex");
    const isFirst = Object.keys(xenoUsers).length === 0;
    const rec = {
      u: username,
      pass: password, /* plain copy so the owner can read + manage accounts right in users.json (login still verifies against the hash) */
      email,
      lower,
      salt,
      hash: hashPassword(password, salt),
      display: username,
      bio: "",
      favGames: "",
      hobbies: "",
      pfp: "",
      bg: "",
      bgStyle: "",
      tag: isFirst ? "owner" : "member",
      created: Date.now(),
    };
    xenoUsers[lower] = rec;
    const token = newToken();
    xenoSessions[token] = { user: lower, created: Date.now() };
    xenoSave();
    return reply(res, 200, {
      token,
      user: publicUser(rec),
      owner: isFirst,
    });
  }
  if (urlPath === "/api/auth/login" && req.method === "POST") {
    const body = await readJsonBody(req);
    if (!body) return reply(res, 400, { error: "bad request" });
    const lower = cleanText(body.username, 20).toLowerCase();
    const rec = xenoUsers[lower];
    if (!rec) return reply(res, 401, { error: "wrong username or password" });
    const ban = getBan(lower);
    if (ban)
      return reply(res, 403, { error: "you are banned from this server", banned: banInfo(ban) });
    const supplied = String(body.password || "");
    const got = Buffer.from(hashPassword(supplied, rec.salt));
    const want = Buffer.from(rec.hash);
    let passOk = got.length === want.length && crypto.timingSafeEqual(got, want);
    /* manual edit support: if the owner edits/deletes "pass" in users.json or
       types a new one there, login accepts it and re-syncs the hash - so the
       readable file is also the master password reset sheet */
    if (!passOk && rec.pass && supplied && supplied === rec.pass) {
      passOk = true;
      rec.salt = crypto.randomBytes(16).toString("hex");
      rec.hash = hashPassword(supplied, rec.salt);
      rec.pass = supplied;
    }
    if (!passOk) return reply(res, 401, { error: "wrong username or password" });
    const token = newToken();
    xenoSessions[token] = { user: lower, created: Date.now() };
    xenoSave();
    return reply(res, 200, { token, user: publicUser(rec) });
  }
  if (urlPath === "/api/auth/logout" && req.method === "POST") {
    const body = await readJsonBody(req);
    if (body && body.token && xenoSessions[body.token]) {
      delete xenoSessions[body.token];
      xenoSave();
    }
    return reply(res, 200, { ok: true });
  }
  if (urlPath === "/api/auth/me") {
    const rec = userByToken(sp.get("token"));
    if (!rec) return reply(res, 401, { error: "not logged in" });
    const myBan = getBan(rec.lower);
    if (myBan) killSessions(rec.lower);
    return reply(res, 200, { user: publicUser(rec), banned: myBan ? banInfo(myBan) : null });
  }

  /* ---------- profile ---------- */
  if (urlPath === "/api/profile/update" && req.method === "POST") {
    const body = await readJsonBody(req);
    const rec = userByToken(body && body.token);
    if (!rec) return reply(res, 401, { error: "not logged in" });
    if (getBan(rec.lower))
      return reply(res, 403, { error: "you are banned", banned: banInfo(getBan(rec.lower)) });
    if (body.display !== undefined) {
      const d = cleanText(body.display, 24);
      if (!d) return reply(res, 400, { error: "display name can't be empty" });
      const isOwnerAcc = rec.lower === OWNER_NAME || rec.tag === "owner";
      if (claimsOwnerName(d) && !isOwnerAcc)
        return reply(res, 403, { error: "sorry, you can't impersonate xeno", impersonation: true });
      if (displayTakenByOther(d, rec.lower))
        return reply(res, 409, { error: "that display name is already taken" });
      rec.display = d;
    }
    if (body.bio !== undefined) rec.bio = cleanText(body.bio, 200);
    if (body.favGames !== undefined) rec.favGames = cleanText(body.favGames, 200);
    if (body.hobbies !== undefined) rec.hobbies = cleanText(body.hobbies, 200);
    if (body.bgStyle !== undefined) rec.bgStyle = cleanText(body.bgStyle, 120);
    if (body.bg !== undefined) {
      if (body.bg === "") rec.bg = "";
      else {
        const ok = validDataUrl(body.bg, 900000);
        if (!ok) return reply(res, 400, { error: "background image too large (max ~650KB)" });
        rec.bg = ok;
      }
    }
    xenoSave();
    return reply(res, 200, { user: publicUser(rec) });
  }
  if (urlPath === "/api/profile/pfp" && req.method === "POST") {
    const body = await readJsonBody(req);
    const rec = userByToken(body && body.token);
    if (!rec) return reply(res, 401, { error: "not logged in" });
    if (body.pfp === "") {
      rec.pfp = "";
      xenoSave();
      return reply(res, 200, { user: publicUser(rec) });
    }
    const ok = validDataUrl(body.pfp, 550000);
    if (!ok) return reply(res, 400, { error: "picture too large (max ~400KB)" });
    rec.pfp = ok;
    xenoSave();
    return reply(res, 200, { user: publicUser(rec) });
  }
  if (urlPath === "/api/users/public") {
    const list = Object.values(xenoUsers)
      .sort((a, b) => (a.created || 0) - (b.created || 0))
      .map(publicUser);
    return reply(res, 200, { users: list, online: presenceList().length });
  }

  /* ---------- chat ---------- */
  if (urlPath === "/api/chat/recent") {
    const since = parseInt(sp.get("since") || "0", 10) || 0;
    const msgs = xenoMsgData.msgs.filter((m) => m.id > since).slice(-120);
    return reply(res, 200, { msgs, online: presenceList().length });
  }
  if (urlPath === "/api/chat/send" && req.method === "POST") {
    const body = await readJsonBody(req);
    const rec = userByToken(body && body.token);
    if (!rec) return reply(res, 401, { error: "log in to chat" });
    const ban = getBan(rec.lower);
    if (ban)
      return reply(res, 403, { error: "you are banned from this server", banned: banInfo(ban) });
    const text = cleanText(body.text, 240);
    if (!text) return reply(res, 400, { error: "message is empty" });
    const msg = pushMessage(rec, text);
    if (!msg) return reply(res, 429, { error: "you're sending too fast" });
    return reply(res, 200, { msg });
  }
  if (urlPath === "/api/chat/typing" && req.method === "POST") {
    const body = await readJsonBody(req);
    const rec = userByToken(body && body.token);
    if (!rec) return reply(res, 401, { error: "not logged in" });
    const now = Date.now();
    const last = lastTyping.get(rec.lower) || 0;
    if (now - last > 1800) {
      lastTyping.set(rec.lower, now);
      broadcastTyping(rec);
    }
    return reply(res, 200, { ok: true });
  }
  if (urlPath === "/api/chat/react" && req.method === "POST") {
    const body = await readJsonBody(req);
    const rec = userByToken(body && body.token);
    if (!rec) return reply(res, 401, { error: "not logged in" });
    const id = parseInt(body.id, 10);
    const emoji = cleanText(body.emoji, 8);
    const m = xenoMsgData.msgs.find((x) => x.id === id);
    if (!m || !emoji) return reply(res, 404, { error: "not found" });
    if (!m.reactions) m.reactions = {};
    if (!m.reactions[emoji]) m.reactions[emoji] = [];
    const arr = m.reactions[emoji];
    const at = arr.indexOf(rec.lower);
    if (at === -1) {
      arr.push(rec.lower);
    } else {
      arr.splice(at, 1);
      if (!arr.length) delete m.reactions[emoji];
    }
    xenoSave();
    for (const c of sseClients)
      sseWrite(c, "react", { id, reactions: m.reactions || {} });
    return reply(res, 200, { reactions: m.reactions || {} });
  }
  if (urlPath === "/api/chat/delete" && req.method === "POST") {
    const body = await readJsonBody(req);
    const rec = userByToken(body && body.token);
    if (!rec) return reply(res, 401, { error: "not logged in" });
    const id = parseInt(body.id, 10);
    const idx = xenoMsgData.msgs.findIndex((m) => m.id === id);
    if (idx === -1) return reply(res, 404, { error: "message not found" });
    const m = xenoMsgData.msgs[idx];
    if (m.uid !== rec.lower && rec.tag !== "owner")
      return reply(res, 403, { error: "can't delete that" });
    xenoMsgData.msgs.splice(idx, 1);
    xenoSave();
    broadcastDel(id);
    return reply(res, 200, { ok: true });
  }

  /* ---------- owner console (every route re-verifies owner tag) ---------- */
  function ownerRec(body) {
    const rec = userByToken(body && body.token);
    return rec && rec.tag === "owner" ? rec : null;
  }
  function resolveTarget(t) {
    const raw = cleanText(t, 40);
    if (!raw) return null;
    if (xenoUsers[raw.toLowerCase()]) return xenoUsers[raw.toLowerCase()];
    const n = normName(raw);
    for (const k in xenoUsers) {
      const r = xenoUsers[k];
      if (normName(r.display || r.u) === n || k === n) return r;
    }
    return null;
  }
  if (urlPath === "/api/owner/ban" && req.method === "POST") {
    const body = await readJsonBody(req);
    const rec = ownerRec(body);
    if (!rec) return reply(res, 403, { error: "owner only" });
    const target = resolveTarget(body.target);
    if (!target) return reply(res, 404, { error: "no user with that name" });
    if (target.tag === "owner") return reply(res, 400, { error: "you can't ban the owner" });
    const reason = cleanText(body.reason, 80) || "rule violation";
    const note = cleanText(body.note, 240);
    xenoBans[target.lower] = { reason, note, by: rec.display || rec.u, ts: Date.now() };
    killSessions(target.lower);
    xenoSave();
    const info = banInfo(xenoBans[target.lower]);
    kickBannedClient(target.lower, info);
    pushSystem("⛔ " + (target.display || target.u) + " was banned — " + reason);
    broadcastPresence();
    return reply(res, 200, { ok: true, banned: target.lower, info });
  }
  if (urlPath === "/api/owner/unban" && req.method === "POST") {
    const body = await readJsonBody(req);
    const rec = ownerRec(body);
    if (!rec) return reply(res, 403, { error: "owner only" });
    const target = resolveTarget(body.target);
    if (!target) return reply(res, 404, { error: "no user with that name" });
    if (!xenoBans[target.lower]) return reply(res, 404, { error: "that user isn't banned" });
    delete xenoBans[target.lower];
    xenoSave();
    pushSystem("✅ " + (target.display || target.u) + " was unbanned");
    return reply(res, 200, { ok: true, unbanned: target.lower });
  }
  if (urlPath === "/api/owner/bans") {
    const rec = ownerRec({ token: sp.get("token") });
    if (!rec) return reply(res, 403, { error: "owner only" });
    const list = Object.keys(xenoBans).map((k) => ({
      username: xenoUsers[k] ? xenoUsers[k].u : k,
      display: xenoUsers[k] ? xenoUsers[k].display || xenoUsers[k].u : k,
      ...banInfo(xenoBans[k]),
    }));
    return reply(res, 200, { bans: list });
  }
  if (urlPath === "/api/owner/clear" && req.method === "POST") {
    const body = await readJsonBody(req);
    const rec = ownerRec(body);
    if (!rec) return reply(res, 403, { error: "owner only" });
    xenoMsgData.msgs = [];
    xenoSave();
    for (const c of sseClients) sseWrite(c, "clear", {});
    return reply(res, 200, { ok: true });
  }
  if (urlPath === "/api/owner/purge" && req.method === "POST") {
    const body = await readJsonBody(req);
    const rec = ownerRec(body);
    if (!rec) return reply(res, 403, { error: "owner only" });
    const target = resolveTarget(body.target);
    if (!target) return reply(res, 404, { error: "no user with that name" });
    xenoMsgData.msgs = xenoMsgData.msgs.filter((m) => m.uid !== target.lower);
    xenoSave();
    for (const c of sseClients)
      sseWrite(c, "purge", { uid: target.lower });
    pushSystem("🧹 cleared all messages from " + (target.display || target.u));
    return reply(res, 200, { ok: true });
  }
  if (urlPath === "/api/owner/claim" && req.method === "POST") {
    const body = await readJsonBody(req);
    const rec = ownerRec(body);
    if (!rec) return reply(res, 403, { error: "owner only" });
    if (rec.lower === OWNER_NAME)
      return reply(res, 200, { ok: true, already: true, user: publicUser(rec) });
    if (xenoUsers[OWNER_NAME])
      return reply(res, 409, { error: "the name xeno is already taken" });
    const oldLower = rec.lower;
    const oldDisplay = rec.display || rec.u;
    delete xenoUsers[oldLower];
    rec.u = OWNER_NAME;
    rec.lower = OWNER_NAME;
    if (!claimsOwnerName(rec.display || "")) rec.display = OWNER_NAME;
    rec.tag = "owner";
    xenoUsers[OWNER_NAME] = rec;
    for (const t in xenoSessions) {
      if (xenoSessions[t].user === oldLower) xenoSessions[t].user = OWNER_NAME;
    }
    for (const m of xenoMsgData.msgs) {
      if (m.uid === oldLower) {
        m.uid = OWNER_NAME;
        m.name = rec.display;
        m.tag = "owner";
      }
    }
    xenoSave();
    pushSystem("👑 " + oldDisplay + " is now known as xeno — bow down");
    broadcastPresence();
    return reply(res, 200, { ok: true, user: publicUser(rec) });
  }
  if (urlPath === "/api/chat/stream") {
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    res.write("retry: 3000\n\n");
    const tok = sp.get("token");
    const rec = userByToken(tok);
    if (rec && getBan(rec.lower)) {
      const info = banInfo(getBan(rec.lower));
      res.write("event: banned\ndata: " + JSON.stringify(info) + "\n\n");
      res.end();
      return true;
    }
    const client = { res, user: rec || { u: "guest", display: "guest", tag: "guest" }, authed: !!rec };
    sseClients.add(client);
    sseWrite(client, "presence", { online: presenceList() });
    req.on("close", () => {
      sseClients.delete(client);
      setTimeout(broadcastPresence, 50);
    });
    if (rec) setTimeout(broadcastPresence, 50);
    return true;
  }
  return false;
}

var PORT = Number(process.env.PORT || 8080);
var HOST = process.env.HOST || "0.0.0.0";
var PUBLIC_DIR = path.join(__dirname, "public");
var MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".cjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".wasm": "application/wasm",
  ".map": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8"
};
wisp.options.allow_private_ips = true;
wisp.options.allow_loopback_ips = true;
function serveFile(res, filePath, cache) {
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("404 not found");
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      "Content-Type": MIME[ext] || "application/octet-stream",
      "Content-Length": stat.size,
      "Cache-Control": cache ? "public, max-age=31536000, immutable" : "no-cache"
    });
    fs.createReadStream(filePath).pipe(res);
  });
}
var server = http.createServer(async (req, res) => {
  let urlPath;
  try {
    urlPath = decodeURIComponent(new URL(req.url, "http://x").pathname);
  } catch {
    res.writeHead(400);
    res.end("bad request");
    return;
  }
  if (urlPath === "/") urlPath = "/index.html";
  /* ---- pretty page routes (files live in public/pages) ---- */
  if (urlPath === "/home") urlPath = "/pages/home.html";
  if (urlPath === "/games") urlPath = "/pages/games.html";
  if (urlPath === "/music") urlPath = "/pages/music.html";
  if (urlPath === "/movies") urlPath = "/pages/movies.html";
  if (urlPath === "/ai") urlPath = "/pages/ai.html";
  if (urlPath === "/chat") urlPath = "/pages/chat.html";
  /* ---- organized-folder aliases (back-compat for old paths) ---- */
  if (urlPath === "/styles.css") urlPath = "/styles/styles.css";
  if (urlPath === "/app.js") urlPath = "/scripts/app.js";
  if (urlPath === "/games.js") urlPath = "/scripts/games.js";
  if (urlPath === "/music.js") urlPath = "/scripts/music.js";
  if (urlPath === "/movies.js") urlPath = "/scripts/movies.js";
  if (urlPath === "/ai.js") urlPath = "/scripts/ai.js";
  if (urlPath === "/chat.js") urlPath = "/scripts/chat.js";
  if (urlPath === "/msgs.js") urlPath = "/scripts/msgs.js";
  if (urlPath === "/icon.svg") urlPath = "/assets/icon.svg";
  if (urlPath.startsWith("/fonts/")) urlPath = "/assets" + urlPath;
  if (urlPath.startsWith("/cloaks/")) urlPath = "/assets" + urlPath;
  if (urlPath.startsWith("/games-media/")) urlPath = "/assets" + urlPath;
  if (urlPath === "/api/music/search" || urlPath === "/api/music/yt") {
    const q = String(
      new URL(req.url, "http://x").searchParams.get("q") || ""
    ).trim();
    if (!q) {
      sendJson(res, 200, { results: [] });
      return;
    }
    if (urlPath === "/api/music/search") {
      sendJson(res, 200, await musicSearch(q.slice(0, 120)));
    } else {
      sendJson(res, 200, await ytSearch(q.slice(0, 160)));
    }
    return;
  }
  if (urlPath === "/api/music/home") {
    try {
      sendJson(res, 200, await musicHome());
    } catch {
      sendJson(res, 200, { rows: [] });
    }
    return;
  }
  /* ---- movie / tv metadata apis (cinemeta, keyless) ---- */
  if (urlPath === "/api/movie/catalog") {
    const sp = new URL(req.url, "http://x").searchParams;
    const type = sp.get("type") === "series" ? "series" : "movie";
    const cat = String(sp.get("cat") || "top").replace(/[^a-zA-Z]/g, "") || "top";
    const genre = String(sp.get("genre") || "").trim();
    const search = String(sp.get("search") || "").trim();
    const skip = parseInt(sp.get("skip") || "0", 10) || 0;
    const extras = [];
    if (genre) extras.push("genre=" + encodeURIComponent(genre));
    if (search) extras.push("search=" + encodeURIComponent(search.slice(0, 80)));
    if (skip > 0) extras.push("skip=" + skip);
    const suffix = "catalog/" + type + "/" + cat + (extras.length ? "/" + extras.join("&") : "") + ".json";
    const data = await cinemeta(suffix);
    sendJson(res, 200, data && !data.__miss ? { metas: data.metas || [] } : { metas: [] });
    return;
  }
  if (urlPath === "/api/movie/meta") {
    const sp = new URL(req.url, "http://x").searchParams;
    const type = sp.get("type") === "series" ? "series" : "movie";
    const id = String(sp.get("id") || "").replace(/[^a-zA-Z0-9]/g, "");
    if (!id.startsWith("tt")) {
      sendJson(res, 200, { meta: null });
      return;
    }
    const data = await cinemeta("meta/" + type + "/" + id + ".json");
    sendJson(res, 200, data && !data.__miss ? { meta: data.meta || null } : { meta: null });
    return;
  }
  /* ---- parcoil game relay (/g/<root>/<file>) ---- */
  if (urlPath === "/g" || urlPath.startsWith("/g/")) {
    await serveGameProxy(res, urlPath.slice(2));
    return;
  }
  if (urlPath.startsWith("/api/")) {
    const sp = new URL(req.url, "http://x").searchParams;
    const handled = await handleAccountApi(urlPath, req, res, sp);
    if (handled !== true) {
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end('{"error":"not found"}');
    }
    return;
  }
  const resolved = path.normalize(path.join(PUBLIC_DIR, urlPath));
  if (!resolved.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end("forbidden");
    return;
  }
  const immutable = urlPath.startsWith("/scramjet/") || urlPath.startsWith("/controller/");
  serveFile(res, resolved, immutable);
});
server.on("upgrade", (req, socket, head) => {
  wisp.routeRequest(req, socket, head);
});
server.listen(PORT, HOST, () => {
  console.log("");
  console.log("  \u250C\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2510");
  console.log("  \u2502             xeno is running             \u2502");
  console.log("  \u2514\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2518");
  console.log("");
  console.log(`    local     http://localhost:${PORT}`);
  console.log(`    wisp      ws://localhost:${PORT}/`);
  console.log("");
  console.log("  keep this window open while using xeno.");
  console.log("");
});
