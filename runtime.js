/* Small runtime that renders the prototype pages: templates with {{ holes }},
   <sc-for>, <sc-if>, <dc-import> and a Component class with state. */
(function () {
  var defs = {};
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var TEXTY = { text: 1, search: 1, email: 1, tel: 1, url: 1, number: 1, password: 1, range: 1, color: 1, date: 1 };

  function DCLogic(props) { this.props = props || {}; this.state = {}; }
  DCLogic.prototype.renderVals = function () { return {}; };
  DCLogic.prototype.setState = function (part, cb) {
    var self = this;
    var next = typeof part === 'function' ? part(self.state, self.props) : part;
    self.state = Object.assign({}, self.state, next || {});
    if (cb) (self._cbs = self._cbs || []).push(cb);
    if (self._queued) return;
    self._queued = true;
    Promise.resolve().then(function () {
      self._queued = false;
      self._render();
      var cbs = self._cbs || []; self._cbs = [];
      cbs.forEach(function (f) { try { f(); } catch (e) { console.error(e); } });
    });
  };
  DCLogic.prototype._render = function () {
    var vals;
    try { vals = this.renderVals() || {}; } catch (e) { console.error(e); return; }
    var vnodes = build(defs[this._name].tree, [vals], false);
    patchChildren(this._host, vnodes);
  };
  window.DCLogic = DCLogic;

  function lookup(path, scopes) {
    var parts = path.split('.');
    var head = parts[0], v, found = false;
    for (var i = scopes.length - 1; i >= 0; i--) {
      if (scopes[i] && Object.prototype.hasOwnProperty.call(scopes[i], head)) { v = scopes[i][head]; found = true; break; }
    }
    if (!found) {
      if (head === 'true') return true;
      if (head === 'false') return false;
      return undefined;
    }
    for (var j = 1; j < parts.length; j++) { if (v == null) return undefined; v = v[parts[j]]; }
    return v;
  }
  var HOLE = /\{\{\s*([^}]+?)\s*\}\}/g;
  var WHOLE = /^\{\{\s*([^}]+?)\s*\}\}$/;
  function interp(str, scopes) {
    return str.replace(HOLE, function (_, p) { var v = lookup(p, scopes); return v == null || v === false ? '' : String(v); });
  }

  function build(nodes, scopes, svg) {
    var out = [];
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (typeof n === 'string') { out.push({ text: interp(n, scopes) }); continue; }
      var tag = n[0], attrs = n[1], kids = n[2];
      if (tag === 'sc-for') {
        var list = lookup((WHOLE.exec(attrs.list) || [0, ''])[1], scopes) || [];
        var as = attrs.as || 'item';
        for (var k = 0; k < list.length; k++) {
          var sc = {}; sc[as] = list[k]; sc[as + 'Index'] = k;
          out.push.apply(out, build(kids, scopes.concat([sc]), svg));
        }
        continue;
      }
      if (tag === 'sc-if') {
        var m = WHOLE.exec(attrs.value || '');
        var cond = m ? lookup(m[1], scopes) : attrs.value;
        if (cond) out.push.apply(out, build(kids, scopes, svg));
        continue;
      }
      if (tag === 'dc-import') {
        var props = {};
        for (var a in attrs) if (a !== 'name' && a.indexOf('hint-') !== 0) {
          var mm = WHOLE.exec(attrs[a]); props[a] = mm ? lookup(mm[1], scopes) : attrs[a];
        }
        out.push({ comp: attrs.name, props: props });
        continue;
      }
      var isSvg = svg || tag === 'svg';
      var vn = { tag: tag, svg: isSvg, attrs: {}, ev: {}, props: {}, kids: null };
      for (var name in attrs) {
        if (name.indexOf('hint-') === 0) continue;
        var raw = attrs[name], w = WHOLE.exec(raw), val = w ? lookup(w[1], scopes) : interp(raw, scopes);
        if (/^on[A-Z]/.test(name)) { if (typeof val === 'function') vn.ev[name.slice(2).toLowerCase()] = val; continue; }
        if (name === 'value' || name === 'checked' || name === 'selected') vn.props[name] = val;
        if ((name.indexOf('aria-') === 0 || name.indexOf('data-') === 0) && typeof val === 'boolean') { vn.attrs[name] = String(val); continue; }
        if (val === false || val == null) continue;
        vn.attrs[name] = val === true ? '' : String(val);
      }
      vn.kids = build(kids, scopes, isSvg && tag !== 'foreignObject');
      out.push(vn);
    }
    return out;
  }

  function eventName(el, type) {
    if (type !== 'change') return type;
    var t = el.tagName.toLowerCase();
    if (t === 'textarea') return 'input';
    if (t === 'input' && TEXTY[(el.getAttribute('type') || 'text').toLowerCase()]) return 'input';
    return 'change';
  }

  function create(vn) {
    if (vn.text !== undefined) return document.createTextNode(vn.text);
    if (vn.comp) {
      var host = document.createElement('dc-c');
      host.style.display = 'contents';
      host.__comp = vn.comp;
      mount(vn.comp, vn.props, host, true);
      return host;
    }
    var el = vn.svg ? document.createElementNS(SVG_NS, vn.tag) : document.createElement(vn.tag);
    el.__attrs = {}; el.__ev = {};
    patchEl(el, vn);
    return el;
  }

  function patchEl(el, vn) {
    var old = el.__attrs || {}, a;
    for (a in old) if (!(a in vn.attrs)) el.removeAttribute(a);
    for (a in vn.attrs) if (old[a] !== vn.attrs[a]) { try { el.setAttribute(a, vn.attrs[a]); } catch (e) {} }
    el.__attrs = vn.attrs;
    el.__ev = el.__ev || {};
    var types = {};
    for (var t in vn.ev) {
      var real = eventName(el, t); types[real] = 1;
      if (!el.__ev[real]) {
        (function (rt) { el.addEventListener(rt, function (e) { var f = el.__ev[rt] && el.__ev[rt].fn; if (f) f(e); }); })(real);
      }
      el.__ev[real] = { fn: vn.ev[t] };
    }
    for (var rt in el.__ev) if (!types[rt]) el.__ev[rt] = { fn: null };
    patchChildren(el, vn.kids || []);
    if ('value' in vn.props && vn.props.value != null && el.value !== String(vn.props.value) && el.type !== 'file') el.value = vn.props.value;
    if ('checked' in vn.props) el.checked = !!vn.props.checked;
    if ('selected' in vn.props) el.selected = !!vn.props.selected;
  }

  function same(node, vn) {
    if (vn.text !== undefined) return node.nodeType === 3;
    if (vn.comp) return node.__comp === vn.comp;
    return node.nodeType === 1 && !node.__comp && node.tagName.toLowerCase() === vn.tag.toLowerCase();
  }

  function patchChildren(parent, vnodes) {
    var nodes = Array.prototype.slice.call(parent.childNodes);
    for (var i = 0; i < vnodes.length; i++) {
      var vn = vnodes[i], node = nodes[i];
      if (node && same(node, vn)) {
        if (vn.text !== undefined) { if (node.nodeValue !== vn.text) node.nodeValue = vn.text; }
        else if (!vn.comp) patchEl(node, vn);
      } else {
        var fresh = create(vn);
        if (node) parent.replaceChild(fresh, node); else parent.appendChild(fresh);
      }
    }
    for (var j = nodes.length - 1; j >= vnodes.length; j--) parent.removeChild(nodes[j]);
  }

  function mount(name, props, host, nested) {
    var d = defs[name];
    if (!d) { console.error('Missing component ' + name); return; }
    var p = Object.assign({}, d.defaults, props || {});
    var inst = new d.Cls(p);
    if (!inst.state) inst.state = {};
    inst.props = p; inst._name = name; inst._host = host;
    inst._render();
    if (inst.componentDidMount) {
      var run = function () { try { inst.componentDidMount(); } catch (e) { console.error(e); } };
      if (nested) Promise.resolve().then(run); else run();
    }
    return inst;
  }

  window.DC = {
    define: function (name, tree, defaults, Cls) { defs[name] = { tree: tree, defaults: defaults || {}, Cls: Cls }; },
    mount: function (name, host) { return mount(name, {}, host, false); }
  };
})();
