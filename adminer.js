(function() {
  "use strict";
  const IS_DEV = false;
  const equalFn = (a, b) => a === b;
  const $PROXY = /* @__PURE__ */ Symbol("solid-proxy");
  const SUPPORTS_PROXY = typeof Proxy === "function";
  const $TRACK = /* @__PURE__ */ Symbol("solid-track");
  const signalOptions = {
    equals: equalFn
  };
  let runEffects = runQueue;
  const STALE = 1;
  const PENDING = 2;
  const UNOWNED = {
    owned: null,
    cleanups: null,
    context: null,
    owner: null
  };
  var Owner = null;
  let Transition = null;
  let ExternalSourceConfig = null;
  let Listener = null;
  let Updates = null;
  let Effects = null;
  let ExecCount = 0;
  function createRoot(fn, detachedOwner) {
    const listener = Listener, owner = Owner, unowned = fn.length === 0, current = detachedOwner === void 0 ? owner : detachedOwner, root = unowned ? UNOWNED : {
      owned: null,
      cleanups: null,
      context: current ? current.context : null,
      owner: current
    }, updateFn = unowned ? fn : () => fn(createDisposer(root));
    Owner = root;
    Listener = null;
    try {
      return runUpdates(updateFn, true);
    } finally {
      Listener = listener;
      Owner = owner;
    }
  }
  function createDisposer(root) {
    return () => untrack(() => cleanNode(root));
  }
  function createSignal(value, options) {
    options = options ? Object.assign({}, signalOptions, options) : signalOptions;
    const s = {
      value,
      observers: null,
      observerSlots: null,
      comparator: options.equals || void 0
    };
    const setter = (value2) => {
      if (typeof value2 === "function") {
        value2 = value2(s.value);
      }
      return writeSignal(s, value2);
    };
    return [readSignal.bind(s), setter];
  }
  function createRenderEffect(fn, value, options) {
    const c = createComputation(fn, value, false, STALE);
    updateComputation(c);
  }
  function createEffect(fn, value, options) {
    runEffects = runUserEffects;
    const c = createComputation(fn, value, false, STALE);
    if (!options || !options.render) c.user = true;
    Effects ? Effects.push(c) : updateComputation(c);
  }
  function createMemo(fn, value, options) {
    options = options ? Object.assign({}, signalOptions, options) : signalOptions;
    const c = createComputation(fn, value, true, 0);
    c.observers = null;
    c.observerSlots = null;
    c.comparator = options.equals || void 0;
    updateComputation(c);
    return readSignal.bind(c);
  }
  function untrack(fn) {
    if (Listener === null) return fn();
    const listener = Listener;
    Listener = null;
    try {
      if (ExternalSourceConfig) ;
      return fn();
    } finally {
      Listener = listener;
    }
  }
  function onMount(fn) {
    createEffect(() => untrack(fn));
  }
  function onCleanup(fn) {
    if (Owner === null) ;
    else if (Owner.cleanups === null) Owner.cleanups = [fn];
    else Owner.cleanups.push(fn);
    return fn;
  }
  function getOwner() {
    return Owner;
  }
  function runWithOwner(o, fn) {
    const prev = Owner;
    const prevListener = Listener;
    Owner = o;
    Listener = null;
    try {
      return runUpdates(fn, true);
    } catch (err) {
      handleError(err);
    } finally {
      Owner = prev;
      Listener = prevListener;
    }
  }
  function repairObserverSlots(source) {
    source.observerSlots = source.observers.map((observer, slot) => {
      const sources = observer.sources;
      if (!sources) return -1;
      for (let i = sources.length - 1; i >= 0; i--) {
        if (sources[i] === source && observer.sourceSlots && observer.sourceSlots[i] === slot) return i;
      }
      return sources.lastIndexOf(source);
    });
  }
  function readSignal() {
    if (this.sources && this.state) {
      if (this.state === STALE) updateComputation(this);
      else {
        const updates = Updates;
        Updates = null;
        runUpdates(() => lookUpstream(this), false);
        Updates = updates;
      }
    }
    if (Listener) {
      const observers = this.observers;
      if (!observers || observers[observers.length - 1] !== Listener) {
        const sSlot = observers ? observers.length : 0;
        if (!Listener.sources) {
          const sources = [this];
          const sourceSlots = [sSlot];
          Listener.sources = sources;
          Listener.sourceSlots = sourceSlots;
        } else {
          Listener.sources.push(this);
          Listener.sourceSlots.push(sSlot);
        }
        if (!observers) {
          const newObservers = [Listener];
          const newObserverSlots = [Listener.sources.length - 1];
          this.observers = newObservers;
          this.observerSlots = newObserverSlots;
        } else {
          if (!this.observerSlots || this.observerSlots.length !== observers.length) repairObserverSlots(this);
          observers.push(Listener);
          this.observerSlots.push(Listener.sources.length - 1);
        }
      }
    }
    return this.value;
  }
  function writeSignal(node, value, isComp) {
    let current = node.value;
    if (!node.comparator || !node.comparator(current, value)) {
      node.value = value;
      if (node.observers && node.observers.length) {
        runUpdates(() => {
          for (let i = 0; i < node.observers.length; i += 1) {
            const o = node.observers[i];
            const TransitionRunning = Transition && Transition.running;
            if (TransitionRunning && Transition.disposed.has(o)) ;
            if (TransitionRunning ? !o.tState : !o.state) {
              if (o.pure) Updates.push(o);
              else Effects.push(o);
              if (o.observers) markDownstream(o);
            }
            if (!TransitionRunning) o.state = STALE;
          }
          if (Updates.length > 1e6) {
            Updates = [];
            if (IS_DEV) ;
            throw new Error();
          }
        }, false);
      }
    }
    return value;
  }
  function updateComputation(node) {
    if (!node.fn) return;
    cleanNode(node, true);
    const time = ExecCount;
    runComputation(node, node.value, time);
  }
  function runComputation(node, value, time) {
    let nextValue;
    const owner = Owner, listener = Listener;
    Listener = Owner = node;
    try {
      nextValue = node.fn(value);
    } catch (err) {
      if (node.pure) {
        {
          node.state = STALE;
          node.owned && node.owned.forEach((n) => cleanNode(n));
          node.owned = null;
        }
      }
      node.updatedAt = time + 1;
      return handleError(err);
    } finally {
      Listener = listener;
      Owner = owner;
    }
    if (!node.updatedAt || node.updatedAt <= time) {
      if (node.updatedAt != null && "observers" in node) {
        writeSignal(node, nextValue);
      } else node.value = nextValue;
      node.updatedAt = time;
    }
  }
  function createComputation(fn, init, pure, state = STALE, options) {
    const c = {
      fn,
      state,
      updatedAt: null,
      owned: null,
      sources: null,
      sourceSlots: null,
      cleanups: null,
      value: init,
      owner: Owner,
      context: Owner ? Owner.context : null,
      pure
    };
    if (Owner === null) ;
    else if (Owner !== UNOWNED) {
      {
        if (!Owner.owned) Owner.owned = [c];
        else Owner.owned.push(c);
      }
    }
    return c;
  }
  function runTop(node) {
    if (node.state === 0) return;
    if (node.state === PENDING) return lookUpstream(node);
    if (node.suspense && untrack(node.suspense.inFallback)) return node.suspense.effects.push(node);
    const ancestors = [node];
    while ((node = node.owner) && (!node.updatedAt || node.updatedAt < ExecCount)) {
      if (node.state) ancestors.push(node);
    }
    for (let i = ancestors.length - 1; i >= 0; i--) {
      node = ancestors[i];
      if (node.state === STALE) {
        updateComputation(node);
      } else if (node.state === PENDING) {
        const updates = Updates;
        Updates = null;
        runUpdates(() => lookUpstream(node, ancestors[0]), false);
        Updates = updates;
      }
    }
  }
  function runUpdates(fn, init) {
    if (Updates) return fn();
    let wait = false;
    if (!init) Updates = [];
    if (Effects) wait = true;
    else Effects = [];
    ExecCount++;
    try {
      const res = fn();
      completeUpdates(wait);
      return res;
    } catch (err) {
      if (!wait) Effects = null;
      Updates = null;
      handleError(err);
    }
  }
  function completeUpdates(wait) {
    if (Updates) {
      runQueue(Updates);
      Updates = null;
    }
    if (wait) return;
    const e = Effects;
    Effects = null;
    if (e.length) runUpdates(() => runEffects(e), false);
  }
  function runQueue(queue) {
    for (let i = 0; i < queue.length; i++) runTop(queue[i]);
  }
  function runUserEffects(queue) {
    let i, userLength = 0;
    for (i = 0; i < queue.length; i++) {
      const e = queue[i];
      if (!e.user) runTop(e);
      else queue[userLength++] = e;
    }
    for (i = 0; i < userLength; i++) runTop(queue[i]);
  }
  function lookUpstream(node, ignore) {
    node.state = 0;
    for (let i = 0; i < node.sources.length; i += 1) {
      const source = node.sources[i];
      if (source.sources) {
        const state = source.state;
        if (state === STALE) {
          if (source !== ignore && (!source.updatedAt || source.updatedAt < ExecCount)) runTop(source);
        } else if (state === PENDING) lookUpstream(source, ignore);
      }
    }
  }
  function markDownstream(node) {
    for (let i = 0; i < node.observers.length; i += 1) {
      const o = node.observers[i];
      if (!o.state) {
        o.state = PENDING;
        if (o.pure) Updates.push(o);
        else Effects.push(o);
        o.observers && markDownstream(o);
      }
    }
  }
  function cleanNode(node, recompute) {
    let i;
    if (node.sources) {
      while (node.sources.length) {
        const source = node.sources.pop(), index = node.sourceSlots.pop(), obs = source.observers;
        if (obs && obs.length) {
          if (!source.observerSlots || source.observerSlots.length !== obs.length) repairObserverSlots(source);
          const n = obs.pop(), s = source.observerSlots.pop();
          if (index < obs.length) {
            n.sourceSlots[s] = index;
            obs[index] = n;
            source.observerSlots[index] = s;
          }
        }
        if (!recompute && (!obs || !obs.length) && Transition) ;
      }
    }
    if (node.tOwned) {
      for (i = node.tOwned.length - 1; i >= 0; i--) cleanNode(node.tOwned[i]);
      delete node.tOwned;
    }
    if (node.owned) {
      for (i = node.owned.length - 1; i >= 0; i--) cleanNode(node.owned[i]);
      node.owned = null;
    }
    if (node.cleanups) {
      for (i = node.cleanups.length - 1; i >= 0; i--) node.cleanups[i]();
      node.cleanups = null;
    }
    node.state = 0;
  }
  function castError(err) {
    if (err instanceof Error) return err;
    return new Error(typeof err === "string" ? err : "Unknown error", {
      cause: err
    });
  }
  function handleError(err, owner = Owner) {
    const error = castError(err);
    throw error;
  }
  const FALLBACK = /* @__PURE__ */ Symbol("fallback");
  function dispose(d) {
    for (let i = 0; i < d.length; i++) d[i]();
  }
  function mapArray(list, mapFn, options = {}) {
    let items = [], mapped = [], disposers = [], len = 0, indexes = mapFn.length > 1 ? [] : null;
    onCleanup(() => dispose(disposers));
    return () => {
      let newItems = list() || [], newLen = newItems.length, i, j;
      newItems[$TRACK];
      return untrack(() => {
        let newIndices, newIndicesNext, temp, tempdisposers, tempIndexes, start, end, newEnd, item;
        if (newLen === 0) {
          if (len !== 0) {
            dispose(disposers);
            disposers = [];
            items = [];
            mapped = [];
            len = 0;
            indexes && (indexes = []);
          }
          if (options.fallback) {
            items = [FALLBACK];
            mapped[0] = createRoot((disposer) => {
              disposers[0] = disposer;
              return options.fallback();
            });
            len = 1;
          }
        } else if (len === 0) {
          mapped = new Array(newLen);
          for (j = 0; j < newLen; j++) {
            items[j] = newItems[j];
            mapped[j] = createRoot(mapper);
          }
          len = newLen;
        } else {
          temp = new Array(newLen);
          tempdisposers = new Array(newLen);
          indexes && (tempIndexes = new Array(newLen));
          for (start = 0, end = Math.min(len, newLen); start < end && items[start] === newItems[start]; start++) ;
          for (end = len - 1, newEnd = newLen - 1; end >= start && newEnd >= start && items[end] === newItems[newEnd]; end--, newEnd--) {
            temp[newEnd] = mapped[end];
            tempdisposers[newEnd] = disposers[end];
            indexes && (tempIndexes[newEnd] = indexes[end]);
          }
          newIndices = /* @__PURE__ */ new Map();
          newIndicesNext = new Array(newEnd + 1);
          for (j = newEnd; j >= start; j--) {
            item = newItems[j];
            i = newIndices.get(item);
            newIndicesNext[j] = i === void 0 ? -1 : i;
            newIndices.set(item, j);
          }
          for (i = start; i <= end; i++) {
            item = items[i];
            j = newIndices.get(item);
            if (j !== void 0 && j !== -1) {
              temp[j] = mapped[i];
              tempdisposers[j] = disposers[i];
              indexes && (tempIndexes[j] = indexes[i]);
              j = newIndicesNext[j];
              newIndices.set(item, j);
            } else disposers[i]();
          }
          for (j = start; j < newLen; j++) {
            if (j in temp) {
              mapped[j] = temp[j];
              disposers[j] = tempdisposers[j];
              if (indexes) {
                indexes[j] = tempIndexes[j];
                indexes[j](j);
              }
            } else mapped[j] = createRoot(mapper);
          }
          mapped = mapped.slice(0, len = newLen);
          items = newItems.slice(0);
        }
        return mapped;
      });
      function mapper(disposer) {
        disposers[j] = disposer;
        if (indexes) {
          const [s, set] = createSignal(j);
          indexes[j] = set;
          return mapFn(newItems[j], s);
        }
        return mapFn(newItems[j]);
      }
    };
  }
  function createComponent(Comp, props) {
    return untrack(() => Comp(props || {}));
  }
  function trueFn() {
    return true;
  }
  const propTraps = {
    get(_, property, receiver) {
      if (property === $PROXY) return receiver;
      return _.get(property);
    },
    has(_, property) {
      if (property === $PROXY) return true;
      return _.has(property);
    },
    set: trueFn,
    deleteProperty: trueFn,
    getOwnPropertyDescriptor(_, property) {
      return {
        configurable: true,
        enumerable: true,
        get() {
          return _.get(property);
        },
        set: trueFn,
        deleteProperty: trueFn
      };
    },
    ownKeys(_) {
      return _.keys();
    }
  };
  function resolveSource(s) {
    return !(s = typeof s === "function" ? s() : s) ? {} : s;
  }
  function resolveSources() {
    for (let i = 0, length = this.length; i < length; ++i) {
      const v = this[i]();
      if (v !== void 0) return v;
    }
  }
  function mergeProps(...sources) {
    let proxy = false;
    for (let i = 0; i < sources.length; i++) {
      const s = sources[i];
      proxy = proxy || !!s && $PROXY in s;
      sources[i] = typeof s === "function" ? (proxy = true, createMemo(s)) : s;
    }
    if (SUPPORTS_PROXY && proxy) {
      return new Proxy({
        get(property) {
          for (let i = sources.length - 1; i >= 0; i--) {
            const v = resolveSource(sources[i])[property];
            if (v !== void 0) return v;
          }
        },
        has(property) {
          for (let i = sources.length - 1; i >= 0; i--) {
            if (property in resolveSource(sources[i])) return true;
          }
          return false;
        },
        keys() {
          const keys = [];
          for (let i = 0; i < sources.length; i++) keys.push(...Object.keys(resolveSource(sources[i])));
          return [...new Set(keys)];
        }
      }, propTraps);
    }
    const sourcesMap = {};
    const defined = /* @__PURE__ */ Object.create(null);
    for (let i = sources.length - 1; i >= 0; i--) {
      const source = sources[i];
      if (!source) continue;
      const sourceKeys = Object.getOwnPropertyNames(source);
      for (let i2 = sourceKeys.length - 1; i2 >= 0; i2--) {
        const key = sourceKeys[i2];
        if (key === "__proto__" || key === "constructor") continue;
        const desc = Object.getOwnPropertyDescriptor(source, key);
        if (!defined[key]) {
          defined[key] = desc.get ? {
            enumerable: true,
            configurable: true,
            get: resolveSources.bind(sourcesMap[key] = [desc.get.bind(source)])
          } : desc.value !== void 0 ? desc : void 0;
        } else {
          const sources2 = sourcesMap[key];
          if (sources2) {
            if (desc.get) sources2.push(desc.get.bind(source));
            else if (desc.value !== void 0) sources2.push(() => desc.value);
          }
        }
      }
    }
    const target = {};
    const definedKeys = Object.keys(defined);
    for (let i = definedKeys.length - 1; i >= 0; i--) {
      const key = definedKeys[i], desc = defined[key];
      if (desc && desc.get) Object.defineProperty(target, key, desc);
      else target[key] = desc ? desc.value : void 0;
    }
    return target;
  }
  function splitProps(props, ...keys) {
    const len = keys.length;
    if (SUPPORTS_PROXY && $PROXY in props) {
      const blocked = len > 1 ? keys.flat() : keys[0];
      const claimed = /* @__PURE__ */ new Set();
      const res = keys.map((k) => {
        const owned = k.filter((property) => !claimed.has(property) && (claimed.add(property), true));
        return new Proxy({
          get(property) {
            return owned.includes(property) ? props[property] : void 0;
          },
          has(property) {
            return owned.includes(property) && property in props;
          },
          keys() {
            return owned.filter((property) => property in props);
          }
        }, propTraps);
      });
      res.push(new Proxy({
        get(property) {
          return blocked.includes(property) ? void 0 : props[property];
        },
        has(property) {
          return blocked.includes(property) ? false : property in props;
        },
        keys() {
          return Object.keys(props).filter((k) => !blocked.includes(k));
        }
      }, propTraps));
      return res;
    }
    const objects = [];
    for (let i = 0; i <= len; i++) {
      objects[i] = {};
    }
    for (const propName of Object.getOwnPropertyNames(props)) {
      let keyIndex = len;
      for (let i = 0; i < keys.length; i++) {
        if (keys[i].includes(propName)) {
          keyIndex = i;
          break;
        }
      }
      const desc = Object.getOwnPropertyDescriptor(props, propName);
      const isDefaultDesc = !desc.get && !desc.set && desc.enumerable && desc.writable && desc.configurable;
      isDefaultDesc ? objects[keyIndex][propName] = desc.value : Object.defineProperty(objects[keyIndex], propName, desc);
    }
    return objects;
  }
  const narrowedError = (name) => `Stale read from <${name}>.`;
  function For(props) {
    const fallback = "fallback" in props && {
      fallback: () => props.fallback
    };
    return createMemo(mapArray(() => props.each, props.children, fallback || void 0));
  }
  function Show(props) {
    const keyed = props.keyed;
    const conditionValue = createMemo(() => props.when, void 0, void 0);
    const condition = keyed ? conditionValue : createMemo(conditionValue, void 0, {
      equals: (a, b) => !a === !b
    });
    return createMemo(() => {
      const c = condition();
      if (c) {
        const child = props.children;
        const fn = typeof child === "function" && child.length > 0;
        return fn ? untrack(() => child(keyed ? c : () => {
          if (!untrack(condition)) throw narrowedError("Show");
          return conditionValue();
        })) : child;
      }
      return props.fallback;
    }, void 0, void 0);
  }
  const booleans = [
    "allowfullscreen",
    "async",
    "alpha",
    "autofocus",
    "autoplay",
    "checked",
    "controls",
    "default",
    "disabled",
    "formnovalidate",
    "hidden",
    "indeterminate",
    "inert",
    "ismap",
    "loop",
    "multiple",
    "muted",
    "nomodule",
    "novalidate",
    "open",
    "playsinline",
    "readonly",
    "required",
    "reversed",
    "seamless",
    "selected",
    "adauctionheaders",
    "browsingtopics",
    "credentialless",
    "defaultchecked",
    "defaultmuted",
    "defaultselected",
    "defer",
    "disablepictureinpicture",
    "disableremoteplayback",
    "preservespitch",
    "shadowrootclonable",
    "shadowrootcustomelementregistry",
    "shadowrootdelegatesfocus",
    "shadowrootserializable",
    "sharedstoragewritable"
  ];
  const Properties = /* @__PURE__ */ new Set([
    "className",
    "value",
    "readOnly",
    "noValidate",
    "formNoValidate",
    "isMap",
    "noModule",
    "playsInline",
    "adAuctionHeaders",
    "allowFullscreen",
    "browsingTopics",
    "defaultChecked",
    "defaultMuted",
    "defaultSelected",
    "disablePictureInPicture",
    "disableRemotePlayback",
    "preservesPitch",
    "shadowRootClonable",
    "shadowRootCustomElementRegistry",
    "shadowRootDelegatesFocus",
    "shadowRootSerializable",
    "sharedStorageWritable",
    ...booleans
  ]);
  const ChildProperties = /* @__PURE__ */ new Set(["innerHTML", "textContent", "innerText", "children"]);
  const Aliases = /* @__PURE__ */ Object.assign(/* @__PURE__ */ Object.create(null), {
    className: "class",
    htmlFor: "for"
  });
  const PropAliases = /* @__PURE__ */ Object.assign(/* @__PURE__ */ Object.create(null), {
    class: "className",
    novalidate: {
      $: "noValidate",
      FORM: 1
    },
    formnovalidate: {
      $: "formNoValidate",
      BUTTON: 1,
      INPUT: 1
    },
    ismap: {
      $: "isMap",
      IMG: 1
    },
    nomodule: {
      $: "noModule",
      SCRIPT: 1
    },
    playsinline: {
      $: "playsInline",
      VIDEO: 1
    },
    readonly: {
      $: "readOnly",
      INPUT: 1,
      TEXTAREA: 1
    },
    adauctionheaders: {
      $: "adAuctionHeaders",
      IFRAME: 1
    },
    allowfullscreen: {
      $: "allowFullscreen",
      IFRAME: 1
    },
    browsingtopics: {
      $: "browsingTopics",
      IMG: 1
    },
    defaultchecked: {
      $: "defaultChecked",
      INPUT: 1
    },
    defaultmuted: {
      $: "defaultMuted",
      AUDIO: 1,
      VIDEO: 1
    },
    defaultselected: {
      $: "defaultSelected",
      OPTION: 1
    },
    disablepictureinpicture: {
      $: "disablePictureInPicture",
      VIDEO: 1
    },
    disableremoteplayback: {
      $: "disableRemotePlayback",
      AUDIO: 1,
      VIDEO: 1
    },
    preservespitch: {
      $: "preservesPitch",
      AUDIO: 1,
      VIDEO: 1
    },
    shadowrootclonable: {
      $: "shadowRootClonable",
      TEMPLATE: 1
    },
    shadowrootdelegatesfocus: {
      $: "shadowRootDelegatesFocus",
      TEMPLATE: 1
    },
    shadowrootserializable: {
      $: "shadowRootSerializable",
      TEMPLATE: 1
    },
    sharedstoragewritable: {
      $: "sharedStorageWritable",
      IFRAME: 1,
      IMG: 1
    }
  });
  function getPropAlias(prop, tagName) {
    const a = PropAliases[prop];
    return typeof a === "object" ? a[tagName] ? a["$"] : void 0 : a;
  }
  const DelegatedEvents = /* @__PURE__ */ new Set(["beforeinput", "click", "dblclick", "contextmenu", "focusin", "focusout", "input", "keydown", "keyup", "mousedown", "mousemove", "mouseout", "mouseover", "mouseup", "pointerdown", "pointermove", "pointerout", "pointerover", "pointerup", "touchend", "touchmove", "touchstart"]);
  const memo = (fn) => createMemo(() => fn());
  function reconcileArrays(parentNode, a, b) {
    let bLength = b.length, aEnd = a.length, bEnd = bLength, aStart = 0, bStart = 0, after = a[aEnd - 1].nextSibling, map = null;
    while (aStart < aEnd || bStart < bEnd) {
      if (a[aStart] === b[bStart]) {
        aStart++;
        bStart++;
        continue;
      }
      while (a[aEnd - 1] === b[bEnd - 1]) {
        aEnd--;
        bEnd--;
      }
      if (aEnd === aStart) {
        const node = bEnd < bLength ? bStart ? b[bStart - 1].nextSibling : b[bEnd - bStart] : after;
        while (bStart < bEnd) parentNode.insertBefore(b[bStart++], node);
      } else if (bEnd === bStart) {
        while (aStart < aEnd) {
          if (!map || !map.has(a[aStart])) a[aStart].remove();
          aStart++;
        }
      } else if (a[aStart] === b[bEnd - 1] && b[bStart] === a[aEnd - 1]) {
        const node = a[--aEnd].nextSibling;
        parentNode.insertBefore(b[bStart++], a[aStart++].nextSibling);
        parentNode.insertBefore(b[--bEnd], node);
        a[aEnd] = b[bEnd];
      } else {
        if (!map) {
          map = /* @__PURE__ */ new Map();
          let i = bStart;
          while (i < bEnd) map.set(b[i], i++);
        }
        const index = map.get(a[aStart]);
        if (index != null) {
          if (bStart < index && index < bEnd) {
            let i = aStart, sequence = 1, t2;
            while (++i < aEnd && i < bEnd) {
              if ((t2 = map.get(a[i])) == null || t2 !== index + sequence) break;
              sequence++;
            }
            if (sequence > index - bStart) {
              const node = a[aStart];
              while (bStart < index) parentNode.insertBefore(b[bStart++], node);
            } else parentNode.replaceChild(b[bStart++], a[aStart++]);
          } else aStart++;
        } else a[aStart++].remove();
      }
    }
  }
  const $$EVENTS = "_$DX_DELEGATE";
  function render(code, element, init, options = {}) {
    let disposer;
    createRoot((dispose2) => {
      disposer = dispose2;
      element === document ? code() : insert(element, code(), element.firstChild ? null : void 0, init);
    }, options.owner);
    return () => {
      disposer();
      element.textContent = "";
    };
  }
  function template(html, isImportNode, isSVG, isMathML) {
    let node;
    const create = () => {
      const t2 = document.createElement("template");
      t2.innerHTML = html;
      return t2.content.firstChild;
    };
    const fn = () => (node || (node = create())).cloneNode(true);
    fn.cloneNode = fn;
    return fn;
  }
  function delegateEvents(eventNames, document2 = window.document) {
    const e = document2[$$EVENTS] || (document2[$$EVENTS] = /* @__PURE__ */ new Set());
    for (let i = 0, l = eventNames.length; i < l; i++) {
      const name = eventNames[i];
      if (!e.has(name)) {
        e.add(name);
        document2.addEventListener(name, eventHandler);
      }
    }
  }
  function setAttribute(node, name, value) {
    if (value == null) node.removeAttribute(name);
    else node.setAttribute(name, value);
  }
  function setBoolAttribute(node, name, value) {
    value ? node.setAttribute(name, "") : node.removeAttribute(name);
  }
  function className(node, value) {
    if (value == null) node.removeAttribute("class");
    else node.className = value;
  }
  function addEventListener(node, name, handler, delegate) {
    if (delegate) {
      if (Array.isArray(handler)) {
        node[`$$${name}`] = handler[0];
        node[`$$${name}Data`] = handler[1];
      } else node[`$$${name}`] = handler;
    } else if (Array.isArray(handler)) {
      const handlerFn = handler[0];
      node.addEventListener(name, handler[0] = (e) => handlerFn.call(node, handler[1], e));
    } else node.addEventListener(name, handler, typeof handler !== "function" && handler);
  }
  function classList(node, value, prev = {}) {
    const classKeys = Object.keys(value || {}), prevKeys = Object.keys(prev);
    let i, len;
    for (i = 0, len = prevKeys.length; i < len; i++) {
      const key = prevKeys[i];
      if (!key || key === "undefined" || value[key]) continue;
      toggleClassKey(node, key, false);
      delete prev[key];
    }
    for (i = 0, len = classKeys.length; i < len; i++) {
      const key = classKeys[i], classValue = !!value[key];
      if (!key || key === "undefined" || prev[key] === classValue || !classValue) continue;
      toggleClassKey(node, key, true);
      prev[key] = classValue;
    }
    return prev;
  }
  function style(node, value, prev) {
    if (!value) return prev ? setAttribute(node, "style") : value;
    const nodeStyle = node.style;
    if (typeof value === "string") return nodeStyle.cssText = value;
    typeof prev === "string" && (nodeStyle.cssText = prev = void 0);
    prev || (prev = {});
    value || (value = {});
    let v, s;
    for (s in prev) {
      value[s] == null && nodeStyle.removeProperty(s);
      delete prev[s];
    }
    for (s in value) {
      v = value[s];
      if (v !== prev[s]) {
        nodeStyle.setProperty(s, v);
        prev[s] = v;
      }
    }
    return prev;
  }
  function spread(node, props = {}, isSVG, skipChildren) {
    const prevProps = {};
    createRenderEffect(() => typeof props.ref === "function" && use(props.ref, node));
    createRenderEffect(() => assign(node, props, isSVG, true, prevProps, true));
    return prevProps;
  }
  function use(fn, element, arg) {
    return untrack(() => fn(element, arg));
  }
  function insert(parent, accessor, marker, initial) {
    if (marker !== void 0 && !initial) initial = [];
    if (typeof accessor !== "function") return insertExpression(parent, accessor, initial, marker);
    createRenderEffect((current) => insertExpression(parent, accessor(), current, marker), initial);
  }
  function assign(node, props, isSVG, skipChildren, prevProps = {}, skipRef = false) {
    props || (props = {});
    for (const prop in prevProps) {
      if (!(prop in props)) {
        if (prop === "children") continue;
        prevProps[prop] = assignProp(node, prop, null, prevProps[prop], isSVG, skipRef, props);
      }
    }
    for (const prop in props) {
      if (prop === "children") {
        continue;
      }
      const value = props[prop];
      prevProps[prop] = assignProp(node, prop, value, prevProps[prop], isSVG, skipRef, props);
    }
  }
  function toPropertyName(name) {
    return name.toLowerCase().replace(/-([a-z])/g, (_, w) => w.toUpperCase());
  }
  function toggleClassKey(node, key, value) {
    const classNames = key.trim().split(/\s+/);
    for (let i = 0, nameLen = classNames.length; i < nameLen; i++) node.classList.toggle(classNames[i], value);
  }
  function assignProp(node, prop, value, prev, isSVG, skipRef, props) {
    let isCE, isProp, isChildProp, propAlias, forceProp;
    if (prop === "style") return style(node, value, prev);
    if (prop === "classList") return classList(node, value, prev);
    if (value === prev) return prev;
    if (prop === "ref") {
      if (!skipRef) value(node);
    } else if (prop.slice(0, 3) === "on:") {
      const e = prop.slice(3);
      prev && node.removeEventListener(e, prev, typeof prev !== "function" && prev);
      value && node.addEventListener(e, value, typeof value !== "function" && value);
    } else if (prop.slice(0, 10) === "oncapture:") {
      const e = prop.slice(10);
      prev && node.removeEventListener(e, prev, true);
      value && node.addEventListener(e, value, true);
    } else if (prop.slice(0, 2) === "on") {
      const name = prop.slice(2).toLowerCase();
      const delegate = DelegatedEvents.has(name);
      if (!delegate && prev) {
        const h = Array.isArray(prev) ? prev[0] : prev;
        node.removeEventListener(name, h);
      }
      if (delegate || value) {
        addEventListener(node, name, value, delegate);
        delegate && delegateEvents([name]);
      }
    } else if (prop.slice(0, 5) === "attr:") {
      setAttribute(node, prop.slice(5), value);
    } else if (prop.slice(0, 5) === "bool:") {
      setBoolAttribute(node, prop.slice(5), value);
    } else if ((forceProp = prop.slice(0, 5) === "prop:") || (isChildProp = ChildProperties.has(prop)) || ((propAlias = getPropAlias(prop, node.tagName)) || (isProp = Properties.has(prop))) || (isCE = node.nodeName.includes("-") || "is" in props)) {
      if (forceProp) {
        prop = prop.slice(5);
        isProp = true;
      }
      if (prop === "class" || prop === "className") className(node, value);
      else if (isCE && !isProp && !isChildProp) node[toPropertyName(prop)] = value;
      else if ((prop === "value" || prop === "defaultValue") && (node.nodeName === "INPUT" || node.nodeName === "TEXTAREA"))
        node[propAlias || prop] = value ?? "";
      else node[propAlias || prop] = value;
    } else {
      setAttribute(node, Aliases[prop] || prop, value);
    }
    return value;
  }
  function eventHandler(e) {
    let node = e.target;
    const key = `$$${e.type}`;
    const oriTarget = e.target;
    const oriCurrentTarget = e.currentTarget;
    const retarget = (value) => Object.defineProperty(e, "target", {
      configurable: true,
      value
    });
    const handleNode = () => {
      const handler = node[key];
      if (handler && !node.disabled) {
        const data = node[`${key}Data`];
        data !== void 0 ? handler.call(node, data, e) : handler.call(node, e);
        if (e.cancelBubble) return;
      }
      node.host && typeof node.host !== "string" && !node.host._$host && node.contains(e.target) && retarget(node.host);
      return true;
    };
    const walkUpTree = () => {
      while (handleNode() && (node = node._$host || node.parentNode || node.host)) ;
    };
    Object.defineProperty(e, "currentTarget", {
      configurable: true,
      get() {
        return node || document;
      }
    });
    try {
      if (e.composedPath) {
        const path = e.composedPath();
        retarget(path[0]);
        for (let i = 0; i < path.length - 2; i++) {
          node = path[i];
          if (!handleNode()) break;
          if (node._$host) {
            node = node._$host;
            walkUpTree();
            break;
          }
          if (node.parentNode === oriCurrentTarget) {
            break;
          }
        }
      } else walkUpTree();
      retarget(oriTarget);
    } finally {
      e = node = null;
    }
  }
  function insertExpression(parent, value, current, marker, unwrapArray) {
    while (typeof current === "function") current = current();
    if (value === current) return current;
    const t2 = typeof value, multi = marker !== void 0;
    parent = multi && current[0] && current[0].parentNode || parent;
    if (t2 === "string" || t2 === "number") {
      if (t2 === "number") {
        value = value.toString();
        if (value === current) return current;
      }
      if (multi) {
        let node = current[0];
        if (node && node.nodeType === 3) {
          node.data !== value && (node.data = value);
        } else node = document.createTextNode(value);
        current = cleanChildren(parent, current, marker, node);
      } else {
        if (current !== "" && typeof current === "string") {
          current = parent.firstChild.data = value;
        } else current = parent.textContent = value;
      }
    } else if (value == null || t2 === "boolean") {
      current = cleanChildren(parent, current, marker);
    } else if (t2 === "function") {
      createRenderEffect(() => {
        let v = value();
        while (typeof v === "function") v = v();
        current = insertExpression(parent, v, current, marker);
      });
      return () => current;
    } else if (Array.isArray(value)) {
      const array = [];
      const currentArray = current && Array.isArray(current);
      if (normalizeIncomingArray(array, value, current, unwrapArray)) {
        createRenderEffect(() => current = insertExpression(parent, array, current, marker, true));
        return () => current;
      }
      if (array.length === 0) {
        current = cleanChildren(parent, current, marker);
        if (multi) return current;
      } else if (currentArray) {
        if (current.length === 0) {
          appendNodes(parent, array, marker);
        } else reconcileArrays(parent, current, array);
      } else {
        current && cleanChildren(parent);
        appendNodes(parent, array);
      }
      current = array;
    } else if (value.nodeType) {
      if (Array.isArray(current)) {
        if (multi) return current = cleanChildren(parent, current, marker, value);
        cleanChildren(parent, current, null, value);
      } else if (current == null || current === "" || !parent.firstChild) {
        parent.appendChild(value);
      } else parent.replaceChild(value, parent.firstChild);
      current = value;
    } else ;
    return current;
  }
  function normalizeIncomingArray(normalized, array, current, unwrap) {
    let dynamic = false;
    for (let i = 0, len = array.length; i < len; i++) {
      let item = array[i], prev = current && current[normalized.length], t2;
      if (item == null || item === true || item === false) ;
      else if ((t2 = typeof item) === "object" && item.nodeType) {
        normalized.push(item);
      } else if (Array.isArray(item)) {
        dynamic = normalizeIncomingArray(normalized, item, prev) || dynamic;
      } else if (t2 === "function") {
        if (unwrap) {
          while (typeof item === "function") item = item();
          dynamic = normalizeIncomingArray(normalized, Array.isArray(item) ? item : [item], Array.isArray(prev) ? prev : [prev]) || dynamic;
        } else {
          normalized.push(item);
          dynamic = true;
        }
      } else {
        const value = String(item);
        if (prev && prev.nodeType === 3 && prev.data === value) normalized.push(prev);
        else normalized.push(document.createTextNode(value));
      }
    }
    return dynamic;
  }
  function appendNodes(parent, array, marker = null) {
    for (let i = 0, len = array.length; i < len; i++) parent.insertBefore(array[i], marker);
  }
  function cleanChildren(parent, current, marker, replacement) {
    if (marker === void 0) return parent.textContent = "";
    const node = replacement || document.createTextNode("");
    if (current.length) {
      let inserted = false;
      for (let i = current.length - 1; i >= 0; i--) {
        const el2 = current[i];
        if (node !== el2) {
          const isParent = el2.parentNode === parent;
          if (!inserted && !i) isParent ? parent.replaceChild(node, el2) : parent.insertBefore(node, marker);
          else isParent && el2.remove();
        } else inserted = true;
      }
    } else parent.insertBefore(node, marker);
    return [node];
  }
  const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
  function createElement(tagName, isSVG = false, is = void 0) {
    return isSVG ? document.createElementNS(SVG_NAMESPACE, tagName) : document.createElement(tagName, {
      is
    });
  }
  function Portal(props) {
    const {
      useShadow
    } = props, marker = document.createTextNode(""), mount = () => props.mount || document.body, owner = getOwner();
    let content;
    createEffect(() => {
      content || (content = runWithOwner(owner, () => createMemo(() => props.children)));
      const el2 = mount();
      if (el2 instanceof HTMLHeadElement) {
        const [clean, setClean] = createSignal(false);
        const cleanup = () => setClean(true);
        createRoot((dispose2) => insert(el2, () => !clean() ? content() : dispose2(), null));
        onCleanup(cleanup);
      } else {
        const container = createElement(props.isSVG ? "g" : "div", props.isSVG), renderRoot = useShadow && container.attachShadow ? container.attachShadow({
          mode: "open"
        }) : container;
        Object.defineProperty(container, "_$host", {
          get() {
            return marker.parentNode;
          },
          configurable: true
        });
        insert(renderRoot, content);
        el2.appendChild(container);
        props.ref && props.ref(container);
        onCleanup(() => el2.contains(container) && el2.removeChild(container));
      }
    }, void 0, {
      render: true
    });
    return marker;
  }
  const DEFAULT_BRAND = {
    title: "Adminer",
    subtitle: "Database manager",
    logo: ""
  };
  const THEME_MODE_KEY = "adminerThemeMode";
  const media = typeof window !== "undefined" && window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
  function validThemeMode(value) {
    return value === "system" || value === "light" || value === "dark";
  }
  function readStoredThemeMode() {
    if (typeof window === "undefined") return "system";
    try {
      const value = window.localStorage.getItem(THEME_MODE_KEY);
      if (validThemeMode(value)) return value;
    } catch {
    }
    const configured = window.AdminerThemeConfig?.defaultTheme;
    return validThemeMode(configured) ? configured : "system";
  }
  const [prefersDark, setPrefersDark] = createSignal(Boolean(media?.matches));
  const [themeModeSignal, setThemeModeSignal] = createSignal(readStoredThemeMode());
  let currentConfig = {};
  let appliedTokenProperties = [];
  function resolvedDark() {
    const mode = themeModeSignal();
    if (mode === "dark") return true;
    if (mode === "light") return false;
    return prefersDark();
  }
  function applyTokens(config, dark) {
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    for (const property of appliedTokenProperties) root.style.removeProperty(property);
    appliedTokenProperties = [];
    const tokens = dark ? config.darkTokens || config.tokens : config.tokens;
    if (!tokens) return;
    for (const [name, value] of Object.entries(tokens)) {
      if (typeof value !== "string" || !/^[a-zA-Z0-9_-]+$/.test(name.replace(/^--/, ""))) continue;
      const property = name.startsWith("--") ? name : `--${name}`;
      root.style.setProperty(property, value);
      appliedTokenProperties.push(property);
    }
  }
  function applyAppearance(config) {
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    const mode = themeModeSignal();
    if (mode === "system") root.removeAttribute("data-theme");
    else root.dataset.theme = mode;
    const dark = resolvedDark();
    root.style.colorScheme = dark ? "dark" : "light";
    applyTokens(config, dark);
  }
  function applyLayoutConfig(config) {
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    const density = config.density === "compact" || config.density === "spacious" ? config.density : "comfortable";
    root.dataset.density = density;
    const sections = Array.isArray(config.hiddenSections) ? config.hiddenSections.filter((value) => typeof value === "string" && value.trim() !== "") : [];
    if (sections.length) root.dataset.atHiddenSections = sections.join(" ");
    else delete root.dataset.atHiddenSections;
    const defaults = density === "compact" ? { y: 4, x: 8, header: 6 } : density === "spacious" ? { y: 10, x: 12, header: 11 } : { y: 7, x: 10, header: 8 };
    let paddedY = defaults.y;
    if (typeof config.rowHeight === "number" && Number.isFinite(config.rowHeight) && config.rowHeight >= 16) {
      paddedY = Math.max(2, Math.round((config.rowHeight - 20) / 2));
    }
    root.style.setProperty("--at-row-padding-y", `${paddedY}px`);
    root.style.setProperty("--at-row-padding-x", `${defaults.x}px`);
    root.style.setProperty("--at-header-padding-y", `${defaults.header}px`);
  }
  function initThemeConfig() {
    currentConfig = typeof window === "undefined" ? {} : window.AdminerThemeConfig || {};
    applyLayoutConfig(currentConfig);
    applyAppearance(currentConfig);
    if (media) {
      const onChange = (event) => {
        setPrefersDark(event.matches);
        applyAppearance(currentConfig);
      };
      if (media.addEventListener) media.addEventListener("change", onChange);
      else if (media.addListener) media.addListener(onChange);
    }
  }
  function themeMode() {
    return themeModeSignal();
  }
  function setThemeMode(mode) {
    if (mode !== "system" && mode !== "light" && mode !== "dark") return;
    setThemeModeSignal(mode);
    try {
      window.localStorage.setItem(THEME_MODE_KEY, mode);
    } catch {
    }
    applyAppearance(currentConfig);
  }
  function themeBrand() {
    const config = typeof window === "undefined" ? void 0 : window.AdminerThemeConfig;
    const brand = config?.brand || {};
    return {
      title: brand.title || DEFAULT_BRAND.title,
      subtitle: brand.subtitle || DEFAULT_BRAND.subtitle,
      logo: brand.logo || DEFAULT_BRAND.logo
    };
  }
  function showDonationNote() {
    const config = typeof window === "undefined" ? void 0 : window.AdminerThemeConfig;
    return config?.showDonationNote !== false;
  }
  function showCreateDatabase() {
    const config = typeof window === "undefined" ? void 0 : window.AdminerThemeConfig;
    return config?.showCreateDatabase !== false;
  }
  const DEFAULT_DATABASE_FAVICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 480"><ellipse cx="240" cy="130" rx="170" ry="70" fill="#60a5fa"/><path d="M70 130v110c0 39 76 70 170 70s170-31 170-70V130c0 39-76 70-170 70S70 169 70 130z" fill="#3b82f6"/><path d="M70 240v110c0 39 76 70 170 70s170-31 170-70V240c0 39-76 70-170 70S70 279 70 240z" fill="#60a5fa"/></svg>';
  function brandFavicon() {
    const logo = themeBrand().logo;
    if (logo) return logo;
    return `data:image/svg+xml,${encodeURIComponent(DEFAULT_DATABASE_FAVICON)}`;
  }
  function showLogout() {
    const config = typeof window === "undefined" ? void 0 : window.AdminerThemeConfig;
    return config?.showLogout !== false;
  }
  function defaultSidebarCollapsed() {
    const config = typeof window === "undefined" ? void 0 : window.AdminerThemeConfig;
    return config?.sidebarDefault === "collapsed";
  }
  function isSectionHidden(name) {
    const config = typeof window === "undefined" ? void 0 : window.AdminerThemeConfig;
    const sections = config?.hiddenSections;
    return Array.isArray(sections) && sections.includes(name);
  }
  const id = { "Select": "Pilih", "Account": "Akun", "System": "Sistem", "Light": "Ringan", "Dark": "Gelap", "Language": "Bahasa", "Theme": "Tema", "Donate": "Donasi", "Log out": "Keluar", "Query": "Pertanyaan", "New ...": "Baru ...", "New table": "meja baru", "New query": "Kueri baru", "Import": "Impor", "Export": "Ekspor", "No tables in this database.": "Tidak ada tabel dalam database ini.", "No matching tables.": "Tidak ada tabel yang cocok.", "Search databases": "Cari database", "Search tables": "Cari tabel", "Database navigation": "Navigasi basis data", "More actions": "Lebih banyak tindakan", "Actions": "Tindakan", "Create database": "Buat basis data", "Open database {name}": "Buka basis data {name}", "No matching databases.": "Tidak ada database yang cocok.", "Databases ({count})": "Basis Data ({count})", "Tables ({count})": "Tabel ({count})", "Logins": "Masuk", "Loading rows…": "Memuat baris…", "No rows": "Tidak ada baris", "Showing {start}–{end} of {total} rows": "Menampilkan {start}–{end} dari {total} baris", "Rows per page": "Baris per halaman", "Previous page": "Halaman sebelumnya", "Next page": "Halaman berikutnya", "Table structure sections": "Bagian struktur tabel", "Table": "Tabel", "Action": "Tindakan", "Database": "Basis data", "Search actions and tables…": "Tindakan pencarian dan tabel…", "Database:": "Basis Data:", "Select database": "Pilih basis data", "Browse {name}": "Jelajahi {name}", "Browse table {name}": "Telusuri tabel {name}", "Edit table {name}": "Sunting tabel {name}", "New Row": "Baris Baru", "Insert a new row": "Sisipkan baris baru", "Indexes": "Indeks", "Foreign keys": "Kunci asing", "Checks": "Cek", "Triggers": "Pemicu", "No secondary indexes defined.": "Tidak ada indeks sekunder yang ditentukan.", "No foreign keys defined.": "Tidak ada kunci asing yang ditentukan.", "No checks defined.": "Tidak ada pemeriksaan yang ditentukan.", "No triggers defined.": "Tidak ada pemicu yang ditentukan.", "Manage indexes": "Kelola indeks", "Add foreign key": "Tambahkan kunci asing", "Add check": "Tambahkan cek", "Add trigger": "Tambahkan pemicu", "Columns": "Kolom", "Sort": "Sortir", "No entries.": "Tidak ada entri.", "Row count": "Jumlah baris", "rows": "baris", "row": "baris", "{count} rows": "{count} baris", "{count} row": "{count} baris", "Tables per page": "Tabel per halaman", "Databases per page": "Database per halaman", "tables": "tabel", "databases": "database", "Showing {start}–{end} of {total} {unit}": "Menampilkan {start}–{end} dari {total} {unit}", "Page {number}": "Halaman {number}", "View": "Lihat", "No tables or views in this database.": "Tidak ada tabel atau tampilan dalam database ini.", "Select {name}": "Pilih {name}", "Select all tables": "Pilih semua tabel", "Table name": "Nama tabel", "Database schema for {name}": "Skema basis data untuk {name}", "Schema": "Skema", "Open {name}": "Buka {name}", "No databases available.": "Tidak ada database yang tersedia.", "Search operator": "Operator pencarian", "Search across table data…": "Telusuri seluruh data tabel…", "Search table data": "Cari data tabel", "Search": "Cari", "Search…": "Cari…", "Search table": "Tabel pencarian", "All columns": "Semua kolom", "Column": "Kolom", "Operator": "Operator", "Advanced": "Lanjutan", "Advanced table filters": "Filter tabel tingkat lanjut", "Export selected rows": "Ekspor baris yang dipilih", "Selected rows": "Baris yang dipilih", "Save changes": "Simpan perubahan", "Click to edit value (Shift+click opens full edit form)": "Klik untuk mengedit nilai (Shift+klik membuka formulir edit lengkap)", "Save": "Simpan", "Cancel": "Batalkan", "Cancel editing this cell": "Batalkan pengeditan sel ini", "No rows in this table.": "Tidak ada baris dalam tabel ini.", "Value": "Nilai", "InnoDB (MySQL default)": "InnoDB (default MySQL)", "InnoDB is selected by default (MySQL-compatible storage engine). A_I selects the auto-increment column. Add at least one column before saving.": "InnoDB dipilih secara default (mesin penyimpanan yang kompatibel dengan MySQL). A_I memilih kolom kenaikan otomatis. Tambahkan setidaknya satu kolom sebelum menyimpan.", "Add at least one column name before saving the table.": "Tambahkan setidaknya satu nama kolom sebelum menyimpan tabel.", "Enter SQL command…": "Masukkan perintah SQL…", "SQL command": "perintah SQL", "Expand full query": "Perluas kueri lengkap", "Collapse query": "Ciutkan kueri", "Tables": "Tabel", "New view": "Tampilan baru", "New procedure": "Prosedur baru", "New function": "Fungsi baru", "New event": "Acara baru", "Edit": "Sunting", "Clone": "Klon", "Delete": "Hapus", "Toggle sidebar": "Alihkan bilah sisi", "Adminer theme": "Tema Admin", "Adminer is free and developed by {author}. A donation helps support its development. {donate}": "Adminer gratis dan dikembangkan oleh {author}. Sumbangan membantu mendukung pengembangannya. {donate}" };
  const ms = { "Select": "Pilih", "Account": "Akaun", "System": "Sistem", "Light": "Cahaya", "Dark": "Gelap", "Language": "Bahasa", "Theme": "Tema", "Donate": "Menderma", "Log out": "Log keluar", "Query": "Pertanyaan", "New ...": "baru...", "New table": "Meja baru", "New query": "Pertanyaan baharu", "Import": "Import", "Export": "Eksport", "No tables in this database.": "Tiada jadual dalam pangkalan data ini.", "No matching tables.": "Tiada jadual yang sepadan.", "Search databases": "Cari pangkalan data", "Search tables": "Cari jadual", "Database navigation": "Navigasi pangkalan data", "More actions": "Lebih banyak tindakan", "Actions": "Tindakan", "Create database": "Buat pangkalan data", "Open database {name}": "Buka pangkalan data {name}", "No matching databases.": "Tiada pangkalan data yang sepadan.", "Databases ({count})": "Pangkalan data ({count})", "Tables ({count})": "Jadual ({count})", "Logins": "Log masuk", "Loading rows…": "Memuatkan baris…", "No rows": "Tiada baris", "Showing {start}–{end} of {total} rows": "Menunjukkan {start}–{end} daripada {total} baris", "Rows per page": "Baris setiap halaman", "Previous page": "Halaman sebelumnya", "Next page": "Halaman seterusnya", "Table structure sections": "Bahagian struktur jadual", "Table": "Jadual", "Action": "Tindakan", "Database": "Pangkalan data", "Search actions and tables…": "Cari tindakan dan jadual…", "Database:": "pangkalan data:", "Select database": "Pilih pangkalan data", "Browse {name}": "Semak imbas {name}", "Browse table {name}": "Semak imbas jadual {name}", "Edit table {name}": "Edit jadual {name}", "New Row": "Baris Baharu", "Insert a new row": "Sisipkan baris baharu", "Indexes": "Indeks", "Foreign keys": "Kunci asing", "Checks": "Cek", "Triggers": "Pencetus", "No secondary indexes defined.": "Tiada indeks sekunder ditakrifkan.", "No foreign keys defined.": "Tiada kunci asing ditakrifkan.", "No checks defined.": "Tiada cek ditentukan.", "No triggers defined.": "Tiada pencetus ditakrifkan.", "Manage indexes": "Urus indeks", "Add foreign key": "Tambah kunci asing", "Add check": "Tambah cek", "Add trigger": "Tambah pencetus", "Columns": "Lajur", "Sort": "Isih", "No entries.": "Tiada penyertaan.", "Row count": "Kiraan baris", "rows": "barisan", "row": "barisan", "{count} rows": "{count} baris", "{count} row": "{count} baris", "Tables per page": "Jadual setiap halaman", "Databases per page": "Pangkalan data setiap halaman", "tables": "meja", "databases": "pangkalan data", "Showing {start}–{end} of {total} {unit}": "Menunjukkan {start}–{end} daripada {total} {unit}", "Page {number}": "Halaman {number}", "View": "Lihat", "No tables or views in this database.": "Tiada jadual atau paparan dalam pangkalan data ini.", "Select {name}": "Pilih {name}", "Select all tables": "Pilih semua jadual", "Table name": "Nama jadual", "Database schema for {name}": "Skema pangkalan data untuk {name}", "Schema": "Skema", "Open {name}": "Buka {name}", "No databases available.": "Tiada pangkalan data tersedia.", "Search operator": "Operator carian", "Search across table data…": "Cari merentas data jadual…", "Search table data": "Cari data jadual", "Search": "Cari", "Search…": "Cari…", "Search table": "Cari jadual", "All columns": "Semua lajur", "Column": "Lajur", "Operator": "Operator", "Advanced": "Maju", "Advanced table filters": "Penapis jadual lanjutan", "Export selected rows": "Eksport baris yang dipilih", "Selected rows": "Baris yang dipilih", "Save changes": "Simpan perubahan", "Click to edit value (Shift+click opens full edit form)": "Klik untuk mengedit nilai (Shift+klik membuka borang edit penuh)", "Save": "Jimat", "Cancel": "Batal", "Cancel editing this cell": "Batalkan pengeditan sel ini", "No rows in this table.": "Tiada baris dalam jadual ini.", "Value": "Nilai", "InnoDB (MySQL default)": "InnoDB (lalai MySQL)", "InnoDB is selected by default (MySQL-compatible storage engine). A_I selects the auto-increment column. Add at least one column before saving.": "InnoDB dipilih secara lalai (enjin storan serasi MySQL). A_I memilih lajur autokenaikan. Tambahkan sekurang-kurangnya satu lajur sebelum menyimpan.", "Add at least one column name before saving the table.": "Tambahkan sekurang-kurangnya satu nama lajur sebelum menyimpan jadual.", "Enter SQL command…": "Masukkan arahan SQL…", "SQL command": "Perintah SQL", "Expand full query": "Kembangkan pertanyaan penuh", "Collapse query": "Runtuhkan pertanyaan", "Tables": "Meja", "New view": "Pandangan baru", "New procedure": "Prosedur baru", "New function": "Fungsi baharu", "New event": "Acara baru", "Edit": "Sunting", "Clone": "Klon", "Delete": "Padam", "Toggle sidebar": "Togol bar sisi", "Adminer theme": "Tema pentadbir", "Adminer is free and developed by {author}. A donation helps support its development. {donate}": "Pentadbir adalah percuma dan dibangunkan oleh {author}. Sumbangan membantu menyokong pembangunannya. {donate}" };
  const bs = { "Select": "Odaberite", "Account": "Račun", "System": "Sistem", "Light": "Light", "Dark": "Dark", "Language": "Jezik", "Theme": "Tema", "Donate": "Donirajte", "Log out": "Odjavite se", "Query": "Upit", "New ...": "Novo ...", "New table": "Novi sto", "New query": "Novi upit", "Import": "Uvoz", "Export": "Izvoz", "No tables in this database.": "Nema tabela u ovoj bazi podataka.", "No matching tables.": "Nema odgovarajućih tabela.", "Search databases": "Pretraži baze podataka", "Search tables": "Pretraži tabele", "Database navigation": "Navigacija u bazi podataka", "More actions": "Više akcija", "Actions": "Akcije", "Create database": "Kreirajte bazu podataka", "Open database {name}": "Otvori bazu podataka {name}", "No matching databases.": "Nema odgovarajućih baza podataka.", "Databases ({count})": "Baze podataka ({count})", "Tables ({count})": "Tabele ({count})", "Logins": "Logins", "Loading rows…": "Učitavanje redova…", "No rows": "Nema redova", "Showing {start}–{end} of {total} rows": "Prikazuje {start}–{end} od {total} reda", "Rows per page": "Redova po stranici", "Previous page": "Prethodna stranica", "Next page": "Sledeća stranica", "Table structure sections": "Sekcije strukture tabele", "Table": "Table", "Action": "Akcija", "Database": "Baza podataka", "Search actions and tables…": "Pretraga radnji i tabela…", "Database:": "baza podataka:", "Select database": "Odaberite bazu podataka", "Browse {name}": "Pregledaj {name}", "Browse table {name}": "Pregledaj tabelu {name}", "Edit table {name}": "Uredi tabelu {name}", "New Row": "Novi red", "Insert a new row": "Umetnite novi red", "Indexes": "Indeksi", "Foreign keys": "Strani ključevi", "Checks": "Čekovi", "Triggers": "Okidači", "No secondary indexes defined.": "Nema definiranih sekundarnih indeksa.", "No foreign keys defined.": "Nema definiranih stranih ključeva.", "No checks defined.": "Nema definiranih provjera.", "No triggers defined.": "Nema definiranih okidača.", "Manage indexes": "Upravljajte indeksima", "Add foreign key": "Dodajte strani ključ", "Add check": "Dodaj ček", "Add trigger": "Dodaj okidač", "Columns": "Kolone", "Sort": "Sortiraj", "No entries.": "Nema unosa.", "Row count": "Broj redova", "rows": "redova", "row": "red", "{count} rows": "{count} redova", "{count} row": "{count} red", "Tables per page": "Tabele po stranici", "Databases per page": "Baze podataka po stranici", "tables": "stolovi", "databases": "baze podataka", "Showing {start}–{end} of {total} {unit}": "Prikaz {start}–{end} od {total} {unit}", "Page {number}": "Stranica {number}", "View": "Pogled", "No tables or views in this database.": "Nema tabela ili pogleda u ovoj bazi podataka.", "Select {name}": "Odaberite {name}", "Select all tables": "Odaberite sve tabele", "Table name": "Naziv tabele", "Database schema for {name}": "Šema baze podataka za {name}", "Schema": "Shema", "Open {name}": "Otvori {name}", "No databases available.": "Nema dostupnih baza podataka.", "Search operator": "Operator pretraživanja", "Search across table data…": "Pretražite podatke u tabeli…", "Search table data": "Pretražite podatke tablice", "Search": "Traži", "Search…": "Traži…", "Search table": "Tabela za pretragu", "All columns": "Sve kolone", "Column": "Kolona", "Operator": "Operater", "Advanced": "Napredno", "Advanced table filters": "Napredni filteri tablica", "Export selected rows": "Izvezi odabrane redove", "Selected rows": "Odabrani redovi", "Save changes": "Sačuvaj promjene", "Click to edit value (Shift+click opens full edit form)": "Kliknite za uređivanje vrijednosti (Shift+klik otvara cijeli obrazac za uređivanje)", "Save": "Sačuvaj", "Cancel": "Otkaži", "Cancel editing this cell": "Otkažite uređivanje ove ćelije", "No rows in this table.": "Nema redaka u ovoj tabeli.", "Value": "Vrijednost", "InnoDB (MySQL default)": "InnoDB (zadana postavka MySQL)", "InnoDB is selected by default (MySQL-compatible storage engine). A_I selects the auto-increment column. Add at least one column before saving.": "InnoDB je odabran prema zadanim postavkama (MySQL-kompatibilna mašina za skladištenje). A_I bira kolonu za automatsko povećanje. Dodajte barem jednu kolonu prije spremanja.", "Add at least one column name before saving the table.": "Dodajte najmanje jedno ime kolone prije spremanja tablice.", "Enter SQL command…": "Unesite SQL naredbu…", "SQL command": "SQL naredba", "Expand full query": "Proširite cijeli upit", "Collapse query": "Sažmi upit", "Tables": "Stolovi", "New view": "Novi pogled", "New procedure": "Nova procedura", "New function": "Nova funkcija", "New event": "Novi događaj", "Edit": "Uredi", "Clone": "Klon", "Delete": "Izbriši", "Toggle sidebar": "Prebaci bočnu traku", "Adminer theme": "Administratorska tema", "Adminer is free and developed by {author}. A donation helps support its development. {donate}": "Adminer je besplatan i razvijen od strane {author}. Donacija pomaže u podršci njegovom razvoju. {donate}" };
  const ca = { "Select": "Seleccioneu", "Account": "Compte", "System": "Sistema", "Light": "Llum", "Dark": "Fosc", "Language": "Llengua", "Theme": "Tema", "Donate": "Donar", "Log out": "Tanca la sessió", "Query": "Consulta", "New ...": "Nou...", "New table": "Nova taula", "New query": "Nova consulta", "Import": "Importar", "Export": "Exporta", "No tables in this database.": "No hi ha taules en aquesta base de dades.", "No matching tables.": "No hi ha taules coincidents.", "Search databases": "Cerca bases de dades", "Search tables": "Cerca taules", "Database navigation": "Navegació per bases de dades", "More actions": "Més accions", "Actions": "Accions", "Create database": "Crea una base de dades", "Open database {name}": "Obre la base de dades {name}", "No matching databases.": "No hi ha bases de dades coincidents.", "Databases ({count})": "Bases de dades ({count})", "Tables ({count})": "Taules ({count})", "Logins": "Inicis de sessió", "Loading rows…": "S'estan carregant files...", "No rows": "Sense files", "Showing {start}–{end} of {total} rows": "Es mostren {start}–{end} de {total} files", "Rows per page": "Files per pàgina", "Previous page": "Pàgina anterior", "Next page": "Pàgina següent", "Table structure sections": "Seccions d'estructura de taula", "Table": "Taula", "Action": "Acció", "Database": "Base de dades", "Search actions and tables…": "Cerca accions i taules...", "Database:": "Base de dades:", "Select database": "Seleccioneu la base de dades", "Browse {name}": "Navega per {name}", "Browse table {name}": "Consulta la taula {name}", "Edit table {name}": "Edita la taula {name}", "New Row": "Fila nova", "Insert a new row": "Insereix una nova fila", "Indexes": "Índexs", "Foreign keys": "Claus estrangeres", "Checks": "xecs", "Triggers": "Disparadors", "No secondary indexes defined.": "No s'han definit índexs secundaris.", "No foreign keys defined.": "No s'han definit claus externes.", "No checks defined.": "No s'han definit controls.", "No triggers defined.": "No s'han definit activadors.", "Manage indexes": "Gestionar índexs", "Add foreign key": "Afegeix una clau estrangera", "Add check": "Afegeix un xec", "Add trigger": "Afegeix disparador", "Columns": "Columnes", "Sort": "Ordena", "No entries.": "No hi ha entrades.", "Row count": "Recompte de files", "rows": "files", "row": "fila", "{count} rows": "{count} files", "{count} row": "{count} fila", "Tables per page": "Taules per pàgina", "Databases per page": "Bases de dades per pàgina", "tables": "taules", "databases": "bases de dades", "Showing {start}–{end} of {total} {unit}": "Es mostren {start}–{end} de {total} {unit}", "Page {number}": "Pàgina {number}", "View": "Veure", "No tables or views in this database.": "No hi ha taules ni vistes en aquesta base de dades.", "Select {name}": "Seleccioneu {name}", "Select all tables": "Seleccioneu totes les taules", "Table name": "Nom de la taula", "Database schema for {name}": "Esquema de base de dades per a {name}", "Schema": "Esquema", "Open {name}": "Obre {name}", "No databases available.": "No hi ha bases de dades disponibles.", "Search operator": "Operador de cerca", "Search across table data…": "Cerca a les dades de la taula...", "Search table data": "Cerca dades de la taula", "Search": "Cerca", "Search…": "Cerca...", "Search table": "Taula de cerca", "All columns": "Totes les columnes", "Column": "Columna", "Operator": "Operador", "Advanced": "Avançat", "Advanced table filters": "Filtres de taula avançats", "Export selected rows": "Exporta les files seleccionades", "Selected rows": "Files seleccionades", "Save changes": "Desa els canvis", "Click to edit value (Shift+click opens full edit form)": "Feu clic per editar el valor (Maj+clic obre el formulari d'edició complet)", "Save": "Desa", "Cancel": "Cancel·la", "Cancel editing this cell": "Cancel·la l'edició d'aquesta cel·la", "No rows in this table.": "No hi ha cap fila en aquesta taula.", "Value": "Valor", "InnoDB (MySQL default)": "InnoDB (MySQL per defecte)", "InnoDB is selected by default (MySQL-compatible storage engine). A_I selects the auto-increment column. Add at least one column before saving.": "InnoDB està seleccionat per defecte (motor d'emmagatzematge compatible amb MySQL). A_I selecciona la columna d'increment automàtic. Afegiu almenys una columna abans de desar.", "Add at least one column name before saving the table.": "Afegiu almenys un nom de columna abans de desar la taula.", "Enter SQL command…": "Introduïu l'ordre SQL...", "SQL command": "Comandament SQL", "Expand full query": "Amplieu la consulta completa", "Collapse query": "Redueix la consulta", "Tables": "Taules", "New view": "Vista nova", "New procedure": "Nou procediment", "New function": "Nova funció", "New event": "Nou esdeveniment", "Edit": "Edita", "Clone": "Clonar", "Delete": "Suprimeix", "Toggle sidebar": "Canvia la barra lateral", "Adminer theme": "Tema de l'administrador", "Adminer is free and developed by {author}. A donation helps support its development. {donate}": "Adminer és gratuït i desenvolupat per {author}. Una donació ajuda a donar suport al seu desenvolupament. {donate}" };
  const cs = { "Select": "Vyberte", "Account": "účet", "System": "Systém", "Light": "Světlo", "Dark": "Tmavý", "Language": "Jazyk", "Theme": "téma", "Donate": "Darovat", "Log out": "Odhlaste se", "Query": "Dotaz", "New ...": "nové...", "New table": "Nový stůl", "New query": "Nový dotaz", "Import": "Importovat", "Export": "Exportovat", "No tables in this database.": "V této databázi nejsou žádné tabulky.", "No matching tables.": "Žádné odpovídající tabulky.", "Search databases": "Prohledávejte databáze", "Search tables": "Prohledejte tabulky", "Database navigation": "Navigace v databázi", "More actions": "Více akcí", "Actions": "Akce", "Create database": "Vytvořit databázi", "Open database {name}": "Otevřít databázi {name}", "No matching databases.": "Žádné odpovídající databáze.", "Databases ({count})": "Databáze ({count})", "Tables ({count})": "Tabulky ({count})", "Logins": "Přihlášení", "Loading rows…": "Načítání řádků…", "No rows": "Žádné řádky", "Showing {start}–{end} of {total} rows": "Zobrazeno {start}–{end} z {total} řádků", "Rows per page": "Počet řádků na stránku", "Previous page": "Předchozí stránka", "Next page": "Další stránka", "Table structure sections": "Sekce struktury tabulky", "Table": "Tabulka", "Action": "Akce", "Database": "databáze", "Search actions and tables…": "Hledat akce a tabulky…", "Database:": "databáze:", "Select database": "Vyberte databázi", "Browse {name}": "Procházet {name}", "Browse table {name}": "Procházet tabulku {name}", "Edit table {name}": "Upravit tabulku {name}", "New Row": "Nový řádek", "Insert a new row": "Vložte nový řádek", "Indexes": "Indexy", "Foreign keys": "Cizí klíče", "Checks": "Kontroly", "Triggers": "Spouštěče", "No secondary indexes defined.": "Nejsou definovány žádné sekundární indexy.", "No foreign keys defined.": "Nejsou definovány žádné cizí klíče.", "No checks defined.": "Nejsou definovány žádné kontroly.", "No triggers defined.": "Nejsou definovány žádné spouštěče.", "Manage indexes": "Správa indexů", "Add foreign key": "Přidat cizí klíč", "Add check": "Přidat šek", "Add trigger": "Přidat spouštěč", "Columns": "Sloupce", "Sort": "Seřadit", "No entries.": "Žádné záznamy.", "Row count": "Počet řádků", "rows": "řádky", "row": "řádek", "{count} rows": "{count} řádků", "{count} row": "{count} řádek", "Tables per page": "Tabulky na stránku", "Databases per page": "Databáze na stránku", "tables": "tabulky", "databases": "databází", "Showing {start}–{end} of {total} {unit}": "Zobrazeno {start}–{end} z {total} {unit}", "Page {number}": "strana {number}", "View": "Zobrazit", "No tables or views in this database.": "V této databázi nejsou žádné tabulky ani pohledy.", "Select {name}": "Vyberte {name}", "Select all tables": "Vyberte všechny tabulky", "Table name": "Název tabulky", "Database schema for {name}": "Schéma databáze pro {name}", "Schema": "Schéma", "Open {name}": "Otevřít {name}", "No databases available.": "Nejsou k dispozici žádné databáze.", "Search operator": "Operátor vyhledávání", "Search across table data…": "Hledat v datech tabulky…", "Search table data": "Prohledejte data tabulky", "Search": "Hledat", "Search…": "Hledat…", "Search table": "Hledat tabulku", "All columns": "Všechny sloupce", "Column": "Sloupec", "Operator": "Operátor", "Advanced": "Pokročilé", "Advanced table filters": "Pokročilé filtry tabulek", "Export selected rows": "Export vybraných řádků", "Selected rows": "Vybrané řádky", "Save changes": "Uložte změny", "Click to edit value (Shift+click opens full edit form)": "Kliknutím upravíte hodnotu (Shift+kliknutí otevře celý formulář pro úpravy)", "Save": "Uložit", "Cancel": "Zrušit", "Cancel editing this cell": "Zrušit úpravy této buňky", "No rows in this table.": "V této tabulce nejsou žádné řádky.", "Value": "Hodnota", "InnoDB (MySQL default)": "InnoDB (výchozí MySQL)", "InnoDB is selected by default (MySQL-compatible storage engine). A_I selects the auto-increment column. Add at least one column before saving.": "Ve výchozím nastavení je vybrán InnoDB (úložný modul kompatibilní s MySQL). A_I vybere sloupec automatického zvýšení. Před uložením přidejte alespoň jeden sloupec.", "Add at least one column name before saving the table.": "Před uložením tabulky přidejte alespoň jeden název sloupce.", "Enter SQL command…": "Zadejte příkaz SQL…", "SQL command": "SQL příkaz", "Expand full query": "Rozbalit celý dotaz", "Collapse query": "Sbalit dotaz", "Tables": "Tabulky", "New view": "Nový pohled", "New procedure": "Nový postup", "New function": "Nová funkce", "New event": "Nová událost", "Edit": "Upravit", "Clone": "Klonovat", "Delete": "Smazat", "Toggle sidebar": "Přepnout postranní panel", "Adminer theme": "Téma správce", "Adminer is free and developed by {author}. A donation helps support its development. {donate}": "Adminer je zdarma a vyvinutý společností {author}. Dar pomáhá podpořit jeho rozvoj. {donate}" };
  const da = { "Select": "Vælg", "Account": "Konto", "System": "System", "Light": "Lys", "Dark": "Mørk", "Language": "Sprog", "Theme": "Tema", "Donate": "Doner", "Log out": "Log ud", "Query": "Forespørgsel", "New ...": "Ny...", "New table": "Nyt bord", "New query": "Ny forespørgsel", "Import": "Importer", "Export": "Eksporter", "No tables in this database.": "Ingen tabeller i denne database.", "No matching tables.": "Ingen matchende tabeller.", "Search databases": "Søg i databaser", "Search tables": "Søg i tabeller", "Database navigation": "Database navigation", "More actions": "Flere handlinger", "Actions": "Handlinger", "Create database": "Opret database", "Open database {name}": "Åbn database {name}", "No matching databases.": "Ingen matchende databaser.", "Databases ({count})": "Databaser ({count})", "Tables ({count})": "Tabeller ({count})", "Logins": "Log ind", "Loading rows…": "Indlæser rækker...", "No rows": "Ingen rækker", "Showing {start}–{end} of {total} rows": "Viser {start}–{end} af {total} rækker", "Rows per page": "Rækker pr. side", "Previous page": "Forrige side", "Next page": "Næste side", "Table structure sections": "Tabelstruktursektioner", "Table": "Bord", "Action": "Handling", "Database": "Database", "Search actions and tables…": "Søg efter handlinger og tabeller...", "Database:": "Database:", "Select database": "Vælg database", "Browse {name}": "Gennemse {name}", "Browse table {name}": "Gennemse tabel {name}", "Edit table {name}": "Rediger tabel {name}", "New Row": "Ny række", "Insert a new row": "Indsæt en ny række", "Indexes": "Indekser", "Foreign keys": "Fremmednøgler", "Checks": "Checks", "Triggers": "Udløsere", "No secondary indexes defined.": "Ingen sekundære indekser defineret.", "No foreign keys defined.": "Ingen fremmednøgler defineret.", "No checks defined.": "Ingen checks defineret.", "No triggers defined.": "Ingen udløsere defineret.", "Manage indexes": "Administrer indekser", "Add foreign key": "Tilføj fremmednøgle", "Add check": "Tilføj check", "Add trigger": "Tilføj trigger", "Columns": "Kolonner", "Sort": "Sorter", "No entries.": "Ingen poster.", "Row count": "Antal rækker", "rows": "rækker", "row": "række", "{count} rows": "{count} rækker", "{count} row": "{count} række", "Tables per page": "Tabeller pr. side", "Databases per page": "Databaser pr. side", "tables": "borde", "databases": "databaser", "Showing {start}–{end} of {total} {unit}": "Viser {start}–{end} af {total} {unit}", "Page {number}": "Side {number}", "View": "Visning", "No tables or views in this database.": "Ingen tabeller eller visninger i denne database.", "Select {name}": "Vælg {name}", "Select all tables": "Vælg alle tabeller", "Table name": "Bordnavn", "Database schema for {name}": "Databaseskema for {name}", "Schema": "Skema", "Open {name}": "Åbn {name}", "No databases available.": "Ingen databaser tilgængelige.", "Search operator": "Søgeoperatør", "Search across table data…": "Søg på tværs af tabeldata...", "Search table data": "Søg tabeldata", "Search": "Søg", "Search…": "Søg...", "Search table": "Søg i tabel", "All columns": "Alle kolonner", "Column": "kolonne", "Operator": "Operatør", "Advanced": "Avanceret", "Advanced table filters": "Avancerede tabelfiltre", "Export selected rows": "Eksporter valgte rækker", "Selected rows": "Udvalgte rækker", "Save changes": "Gem ændringer", "Click to edit value (Shift+click opens full edit form)": "Klik for at redigere værdi (Shift+klik åbner fuld redigeringsformular)", "Save": "Gem", "Cancel": "Annuller", "Cancel editing this cell": "Annuller redigering af denne celle", "No rows in this table.": "Ingen rækker i denne tabel.", "Value": "Værdi", "InnoDB (MySQL default)": "InnoDB (MySQL standard)", "InnoDB is selected by default (MySQL-compatible storage engine). A_I selects the auto-increment column. Add at least one column before saving.": "InnoDB er valgt som standard (MySQL-kompatibel lagermotor). A_I vælger kolonnen med automatisk stigning. Tilføj mindst én kolonne, før du gemmer.", "Add at least one column name before saving the table.": "Tilføj mindst ét ​​kolonnenavn, før du gemmer tabellen.", "Enter SQL command…": "Indtast SQL-kommando...", "SQL command": "SQL kommando", "Expand full query": "Udvid hele forespørgslen", "Collapse query": "Skjul forespørgslen", "Tables": "Tabeller", "New view": "Ny udsigt", "New procedure": "Ny procedure", "New function": "Ny funktion", "New event": "Ny begivenhed", "Edit": "Rediger", "Clone": "Klon", "Delete": "Slet", "Toggle sidebar": "Skift sidebjælke", "Adminer theme": "Administrator tema", "Adminer is free and developed by {author}. A donation helps support its development. {donate}": "Adminer er gratis og udviklet af {author}. En donation er med til at støtte dens udvikling. {donate}" };
  const de = { "Select": "Auswählen", "Account": "Konto", "System": "System", "Light": "Licht", "Dark": "Dunkel", "Language": "Sprache", "Theme": "Thema", "Donate": "Spenden", "Log out": "Abmelden", "Query": "Abfrage", "New ...": "Neu ...", "New table": "Neuer Tisch", "New query": "Neue Abfrage", "Import": "Importieren", "Export": "Exportieren", "No tables in this database.": "Keine Tabellen in dieser Datenbank.", "No matching tables.": "Keine passenden Tabellen.", "Search databases": "Datenbanken durchsuchen", "Search tables": "Suchtabellen", "Database navigation": "Datenbanknavigation", "More actions": "Weitere Aktionen", "Actions": "Aktionen", "Create database": "Datenbank erstellen", "Open database {name}": "Datenbank öffnen {name}", "No matching databases.": "Keine passenden Datenbanken.", "Databases ({count})": "Datenbanken ({count})", "Tables ({count})": "Tabellen ({count})", "Logins": "Anmeldungen", "Loading rows…": "Zeilen werden geladen…", "No rows": "Keine Reihen", "Showing {start}–{end} of {total} rows": "Zeigt {start}–{end} von {total} Zeilen", "Rows per page": "Zeilen pro Seite", "Previous page": "Vorherige Seite", "Next page": "Nächste Seite", "Table structure sections": "Tabellenstrukturabschnitte", "Table": "Tisch", "Action": "Aktion", "Database": "Datenbank", "Search actions and tables…": "Suchaktionen und Tabellen…", "Database:": "Datenbank:", "Select database": "Datenbank auswählen", "Browse {name}": "Durchsuchen {name}", "Browse table {name}": "Tabelle durchsuchen {name}", "Edit table {name}": "Tabelle bearbeiten {name}", "New Row": "Neue Zeile", "Insert a new row": "Fügen Sie eine neue Zeile ein", "Indexes": "Indizes", "Foreign keys": "Fremdschlüssel", "Checks": "Schecks", "Triggers": "Auslöser", "No secondary indexes defined.": "Keine sekundären Indizes definiert.", "No foreign keys defined.": "Keine Fremdschlüssel definiert.", "No checks defined.": "Keine Prüfungen definiert.", "No triggers defined.": "Keine Auslöser definiert.", "Manage indexes": "Indizes verwalten", "Add foreign key": "Fremdschlüssel hinzufügen", "Add check": "Scheck hinzufügen", "Add trigger": "Auslöser hinzufügen", "Columns": "Spalten", "Sort": "Sortieren", "No entries.": "Keine Einträge.", "Row count": "Zeilenanzahl", "rows": "Reihen", "row": "Reihe", "{count} rows": "{count} Zeilen", "{count} row": "{count} Zeile", "Tables per page": "Tabellen pro Seite", "Databases per page": "Datenbanken pro Seite", "tables": "Tische", "databases": "Datenbanken", "Showing {start}–{end} of {total} {unit}": "Zeigt {start}–{end} von {total} {unit}", "Page {number}": "Seite {number}", "View": "Ansicht", "No tables or views in this database.": "Keine Tabellen oder Ansichten in dieser Datenbank.", "Select {name}": "Wählen Sie {name}", "Select all tables": "Wählen Sie alle Tabellen aus", "Table name": "Tabellenname", "Database schema for {name}": "Datenbankschema für {name}", "Schema": "Schema", "Open {name}": "Öffnen Sie {name}", "No databases available.": "Keine Datenbanken verfügbar.", "Search operator": "Suchoperator", "Search across table data…": "Tabellendaten durchsuchen…", "Search table data": "Tabellendaten durchsuchen", "Search": "Suchen", "Search…": "Suchen…", "Search table": "Suchtabelle", "All columns": "Alle Spalten", "Column": "Spalte", "Operator": "Betreiber", "Advanced": "Fortgeschritten", "Advanced table filters": "Erweiterte Tabellenfilter", "Export selected rows": "Ausgewählte Zeilen exportieren", "Selected rows": "Ausgewählte Zeilen", "Save changes": "Änderungen speichern", "Click to edit value (Shift+click opens full edit form)": "Klicken Sie, um den Wert zu bearbeiten (Umschalt+Klick öffnet das vollständige Bearbeitungsformular)", "Save": "Speichern", "Cancel": "Abbrechen", "Cancel editing this cell": "Brechen Sie die Bearbeitung dieser Zelle ab", "No rows in this table.": "Keine Zeilen in dieser Tabelle.", "Value": "Wert", "InnoDB (MySQL default)": "InnoDB (MySQL-Standard)", "InnoDB is selected by default (MySQL-compatible storage engine). A_I selects the auto-increment column. Add at least one column before saving.": "Standardmäßig ist InnoDB ausgewählt (MySQL-kompatible Speicher-Engine). A_I wählt die Spalte für die automatische Inkrementierung aus. Fügen Sie vor dem Speichern mindestens eine Spalte hinzu.", "Add at least one column name before saving the table.": "Fügen Sie mindestens einen Spaltennamen hinzu, bevor Sie die Tabelle speichern.", "Enter SQL command…": "Geben Sie den SQL-Befehl ein…", "SQL command": "SQL-Befehl", "Expand full query": "Vollständige Abfrage erweitern", "Collapse query": "Abfrage ausblenden", "Tables": "Tische", "New view": "Neue Ansicht", "New procedure": "Neues Verfahren", "New function": "Neue Funktion", "New event": "Neue Veranstaltung", "Edit": "Bearbeiten", "Clone": "Klonen", "Delete": "Löschen", "Toggle sidebar": "Seitenleiste umschalten", "Adminer theme": "Adminer-Thema", "Adminer is free and developed by {author}. A donation helps support its development. {donate}": "Adminer ist kostenlos und wurde von {author} entwickelt. Eine Spende hilft, die Entwicklung zu unterstützen. {donate}" };
  const et = { "Select": "Valige", "Account": "konto", "System": "Süsteem", "Light": "Valgus", "Dark": "Tume", "Language": "Keel", "Theme": "Teema", "Donate": "Anneta", "Log out": "Logi välja", "Query": "Päring", "New ...": "Uus...", "New table": "Uus laud", "New query": "Uus päring", "Import": "Import", "Export": "Ekspordi", "No tables in this database.": "Selles andmebaasis pole tabeleid.", "No matching tables.": "Sobivaid tabeleid pole.", "Search databases": "Otsi andmebaasidest", "Search tables": "Otsi tabeleid", "Database navigation": "Andmebaasi navigeerimine", "More actions": "Rohkem toiminguid", "Actions": "Tegevused", "Create database": "Loo andmebaas", "Open database {name}": "Ava andmebaas {name}", "No matching databases.": "Ühtegi sobivat andmebaasi pole.", "Databases ({count})": "Andmebaasid ({count})", "Tables ({count})": "Tabelid ({count})", "Logins": "Sisselogimised", "Loading rows…": "Ridade laadimine…", "No rows": "Ei mingeid ridu", "Showing {start}–{end} of {total} rows": "Kuvatakse {start}–{end} {total}-st", "Rows per page": "Rida lehekülje kohta", "Previous page": "Eelmine leht", "Next page": "Järgmine leht", "Table structure sections": "Tabeli struktuuri sektsioonid", "Table": "Tabel", "Action": "Tegevus", "Database": "Andmebaas", "Search actions and tables…": "Otsi toiminguid ja tabeleid…", "Database:": "Andmebaas:", "Select database": "Valige andmebaas", "Browse {name}": "Sirvi {name}", "Browse table {name}": "Sirvi tabelit {name}", "Edit table {name}": "Muuda tabelit {name}", "New Row": "Uus rida", "Insert a new row": "Sisesta uus rida", "Indexes": "Indeksid", "Foreign keys": "Võõrvõtmed", "Checks": "Kontrollid", "Triggers": "Päästikud", "No secondary indexes defined.": "Teiseseid indekseid pole määratletud.", "No foreign keys defined.": "Võõrvõtmeid pole määratletud.", "No checks defined.": "Tšekke pole määratletud.", "No triggers defined.": "Päästikuid pole määratletud.", "Manage indexes": "Halda indekseid", "Add foreign key": "Lisa võõrvõti", "Add check": "Lisa tšekk", "Add trigger": "Lisa päästik", "Columns": "Veerud", "Sort": "Sorteeri", "No entries.": "Sissekanded puuduvad.", "Row count": "Ridade arv", "rows": "read", "row": "rida", "{count} rows": "{count} rida", "{count} row": "{count} rida", "Tables per page": "Tabelid lehekülje kohta", "Databases per page": "Andmebaasid lehekülje kohta", "tables": "tabelid", "databases": "andmebaasid", "Showing {start}–{end} of {total} {unit}": "Kuvatakse {start}–{end} / {total} {unit}", "Page {number}": "Lehekülg {number}", "View": "Vaade", "No tables or views in this database.": "Selles andmebaasis pole tabeleid ega vaateid.", "Select {name}": "Valige {name}", "Select all tables": "Valige kõik tabelid", "Table name": "Tabeli nimi", "Database schema for {name}": "{name} andmebaasiskeem", "Schema": "Skeem", "Open {name}": "Ava {name}", "No databases available.": "Andmebaase pole saadaval.", "Search operator": "Otsinguoperaator", "Search across table data…": "Otsige tabeliandmetest…", "Search table data": "Otsige tabeli andmeid", "Search": "Otsi", "Search…": "Otsi…", "Search table": "Otsi tabel", "All columns": "Kõik veerud", "Column": "Veerg", "Operator": "Operaator", "Advanced": "Täpsemalt", "Advanced table filters": "Täiustatud tabelifiltrid", "Export selected rows": "Ekspordi valitud read", "Selected rows": "Valitud read", "Save changes": "Salvestage muudatused", "Click to edit value (Shift+click opens full edit form)": "Klõpsake väärtuse muutmiseks (tõstuklahv + klõps avab täieliku muutmisvormi)", "Save": "Salvesta", "Cancel": "Tühista", "Cancel editing this cell": "Tühista selle lahtri redigeerimine", "No rows in this table.": "Selles tabelis pole ridu.", "Value": "Väärtus", "InnoDB (MySQL default)": "InnoDB (MySQL vaikimisi)", "InnoDB is selected by default (MySQL-compatible storage engine). A_I selects the auto-increment column. Add at least one column before saving.": "Vaikimisi on valitud InnoDB (MySQL-iga ühilduv salvestusmootor). A_I valib automaatse suurendamise veeru. Enne salvestamist lisage vähemalt üks veerg.", "Add at least one column name before saving the table.": "Enne tabeli salvestamist lisage vähemalt üks veeru nimi.", "Enter SQL command…": "Sisestage SQL-käsk…", "SQL command": "SQL käsk", "Expand full query": "Laienda täielikku päringut", "Collapse query": "Ahenda päring", "Tables": "Tabelid", "New view": "Uus vaade", "New procedure": "Uus protseduur", "New function": "Uus funktsioon", "New event": "Uus sündmus", "Edit": "Muuda", "Clone": "Klooni", "Delete": "Kustuta", "Toggle sidebar": "Lülitage külgriba sisse", "Adminer theme": "Admineri teema", "Adminer is free and developed by {author}. A donation helps support its development. {donate}": "Adminer on tasuta ja selle on välja töötanud {author}. Annetus aitab selle arengut toetada. {donate}" };
  const es = { "Select": "Seleccionar", "Account": "cuenta", "System": "Sistema", "Light": "Luz", "Dark": "oscuro", "Language": "Idioma", "Theme": "Tema", "Donate": "Donar", "Log out": "Cerrar sesión", "Query": "Consulta", "New ...": "Nuevo...", "New table": "Nueva mesa", "New query": "Nueva consulta", "Import": "Importar", "Export": "Exportar", "No tables in this database.": "No hay tablas en esta base de datos.", "No matching tables.": "No hay tablas coincidentes.", "Search databases": "Buscar bases de datos", "Search tables": "Buscar tablas", "Database navigation": "Navegación de base de datos", "More actions": "Más acciones", "Actions": "Acciones", "Create database": "Crear base de datos", "Open database {name}": "Abrir base de datos {name}", "No matching databases.": "No hay bases de datos coincidentes.", "Databases ({count})": "Bases de datos ({count})", "Tables ({count})": "Tablas ({count})", "Logins": "Inicios de sesión", "Loading rows…": "Cargando filas…", "No rows": "Sin filas", "Showing {start}–{end} of {total} rows": "Mostrando {start}–{end} de {total} filas", "Rows per page": "Filas por página", "Previous page": "Pagina anterior", "Next page": "Página siguiente", "Table structure sections": "Secciones de estructura de mesa", "Table": "mesa", "Action": "acción", "Database": "Base de datos", "Search actions and tables…": "Buscar acciones y tablas…", "Database:": "Base de datos:", "Select database": "Seleccionar base de datos", "Browse {name}": "Explorar {name}", "Browse table {name}": "Examinar tabla {name}", "Edit table {name}": "Editar tabla {name}", "New Row": "Nueva fila", "Insert a new row": "Insertar una nueva fila", "Indexes": "Índices", "Foreign keys": "claves foráneas", "Checks": "cheques", "Triggers": "Desencadenantes", "No secondary indexes defined.": "No hay índices secundarios definidos.", "No foreign keys defined.": "No hay claves foráneas definidas.", "No checks defined.": "No hay controles definidos.", "No triggers defined.": "No se han definido desencadenantes.", "Manage indexes": "Administrar índices", "Add foreign key": "Agregar clave externa", "Add check": "Agregar cheque", "Add trigger": "Agregar disparador", "Columns": "columnas", "Sort": "ordenar", "No entries.": "Sin entradas.", "Row count": "recuento de filas", "rows": "filas", "row": "fila", "{count} rows": "{count} filas", "{count} row": "{count} fila", "Tables per page": "Tablas por página", "Databases per page": "Bases de datos por página", "tables": "mesas", "databases": "bases de datos", "Showing {start}–{end} of {total} {unit}": "Mostrando {start}–{end} de {total} {unit}", "Page {number}": "Página {number}", "View": "Ver", "No tables or views in this database.": "No hay tablas ni vistas en esta base de datos.", "Select {name}": "Seleccione {name}", "Select all tables": "Seleccionar todas las mesas", "Table name": "Nombre de la tabla", "Database schema for {name}": "Esquema de base de datos para {name}", "Schema": "esquema", "Open {name}": "Abrir {name}", "No databases available.": "No hay bases de datos disponibles.", "Search operator": "Operador de búsqueda", "Search across table data…": "Buscar en los datos de la tabla...", "Search table data": "Buscar datos de la tabla", "Search": "Buscar", "Search…": "Buscar…", "Search table": "Tabla de búsqueda", "All columns": "Todas las columnas", "Column": "columna", "Operator": "Operador", "Advanced": "Avanzado", "Advanced table filters": "Filtros de tabla avanzados", "Export selected rows": "Exportar filas seleccionadas", "Selected rows": "Filas seleccionadas", "Save changes": "Guardar cambios", "Click to edit value (Shift+click opens full edit form)": "Haga clic para editar el valor (Mayús+clic abre el formulario de edición completo)", "Save": "Guardar", "Cancel": "Cancelar", "Cancel editing this cell": "Cancelar edición de esta celda", "No rows in this table.": "No hay filas en esta tabla.", "Value": "Valor", "InnoDB (MySQL default)": "InnoDB (predeterminado MySQL)", "InnoDB is selected by default (MySQL-compatible storage engine). A_I selects the auto-increment column. Add at least one column before saving.": "InnoDB está seleccionado de forma predeterminada (motor de almacenamiento compatible con MySQL). A_I selecciona la columna de incremento automático. Agregue al menos una columna antes de guardar.", "Add at least one column name before saving the table.": "Agregue al menos un nombre de columna antes de guardar la tabla.", "Enter SQL command…": "Ingrese el comando SQL…", "SQL command": "comando SQL", "Expand full query": "Ampliar consulta completa", "Collapse query": "Contraer consulta", "Tables": "Mesas", "New view": "Nueva vista", "New procedure": "Nuevo procedimiento", "New function": "Nueva función", "New event": "Nuevo evento", "Edit": "Editar", "Clone": "clonar", "Delete": "Eliminar", "Toggle sidebar": "Alternar barra lateral", "Adminer theme": "Tema de administrador", "Adminer is free and developed by {author}. A donation helps support its development. {donate}": "Adminer es gratuito y está desarrollado por {author}. Una donación ayuda a apoyar su desarrollo. {donate}" };
  const fr = { "Select": "Sélectionnez", "Account": "Compte", "System": "Système", "Light": "Lumière", "Dark": "Sombre", "Language": "Langue", "Theme": "Thème", "Donate": "Faire un don", "Log out": "Se déconnecter", "Query": "Requête", "New ...": "Nouveau...", "New table": "Nouveau tableau", "New query": "Nouvelle requête", "Import": "Importer", "Export": "Exporter", "No tables in this database.": "Aucune table dans cette base de données.", "No matching tables.": "Aucune table correspondante.", "Search databases": "Rechercher des bases de données", "Search tables": "Tableaux de recherche", "Database navigation": "Navigation dans la base de données", "More actions": "Plus de propositions", "Actions": "Actions", "Create database": "Créer une base de données", "Open database {name}": "Ouvrir la base de données {name}", "No matching databases.": "Aucune base de données correspondante.", "Databases ({count})": "Bases de données ({count})", "Tables ({count})": "Tableaux ({count})", "Logins": "Connexions", "Loading rows…": "Chargement des lignes…", "No rows": "Aucune ligne", "Showing {start}–{end} of {total} rows": "Affichage de {start}–{end} lignes sur {total}", "Rows per page": "Lignes par page", "Previous page": "Page précédente", "Next page": "Page suivante", "Table structure sections": "Sections de la structure du tableau", "Table": "Tableau", "Action": "Action", "Database": "Base de données", "Search actions and tables…": "Rechercher des actions et des tableaux…", "Database:": "Base de données :", "Select database": "Sélectionnez la base de données", "Browse {name}": "Parcourir {name}", "Browse table {name}": "Parcourir le tableau {name}", "Edit table {name}": "Modifier le tableau {name}", "New Row": "Nouvelle ligne", "Insert a new row": "Insérer une nouvelle ligne", "Indexes": "Index", "Foreign keys": "Clés étrangères", "Checks": "Chèques", "Triggers": "Déclencheurs", "No secondary indexes defined.": "Aucun index secondaire défini.", "No foreign keys defined.": "Aucune clé étrangère définie.", "No checks defined.": "Aucun contrôle défini.", "No triggers defined.": "Aucun déclencheur défini.", "Manage indexes": "Gérer les index", "Add foreign key": "Ajouter une clé étrangère", "Add check": "Ajouter un chèque", "Add trigger": "Ajouter un déclencheur", "Columns": "Colonnes", "Sort": "Trier", "No entries.": "Aucune entrée.", "Row count": "Nombre de lignes", "rows": "lignes", "row": "rangée", "{count} rows": "{count} lignes", "{count} row": "{count} ligne", "Tables per page": "Tableaux par page", "Databases per page": "Bases de données par page", "tables": "tableaux", "databases": "bases de données", "Showing {start}–{end} of {total} {unit}": "Affichage de {start}–{end} sur {total} {unit}", "Page {number}": "Page {number}", "View": "Voir", "No tables or views in this database.": "Aucune table ou vue dans cette base de données.", "Select {name}": "Sélectionnez {name}", "Select all tables": "Sélectionnez tous les tableaux", "Table name": "Nom du tableau", "Database schema for {name}": "Schéma de base de données pour {name}", "Schema": "Schéma", "Open {name}": "Ouvrir {name}", "No databases available.": "Aucune base de données disponible.", "Search operator": "Opérateur de recherche", "Search across table data…": "Rechercher dans les données du tableau…", "Search table data": "Rechercher des données dans le tableau", "Search": "Rechercher", "Search…": "Rechercher…", "Search table": "Tableau de recherche", "All columns": "Toutes les colonnes", "Column": "Colonne", "Operator": "Opérateur", "Advanced": "Avancé", "Advanced table filters": "Filtres de tableau avancés", "Export selected rows": "Exporter les lignes sélectionnées", "Selected rows": "Lignes sélectionnées", "Save changes": "Enregistrer les modifications", "Click to edit value (Shift+click opens full edit form)": "Cliquez pour modifier la valeur (Maj+clic ouvre le formulaire de modification complet)", "Save": "Enregistrer", "Cancel": "Annuler", "Cancel editing this cell": "Annuler la modification de cette cellule", "No rows in this table.": "Aucune ligne dans ce tableau.", "Value": "Valeur", "InnoDB (MySQL default)": "InnoDB (MySQL par défaut)", "InnoDB is selected by default (MySQL-compatible storage engine). A_I selects the auto-increment column. Add at least one column before saving.": "InnoDB est sélectionné par défaut (moteur de stockage compatible MySQL). A_I sélectionne la colonne à incrémentation automatique. Ajoutez au moins une colonne avant d'enregistrer.", "Add at least one column name before saving the table.": "Ajoutez au moins un nom de colonne avant d'enregistrer la table.", "Enter SQL command…": "Entrez la commande SQL…", "SQL command": "Commande SQL", "Expand full query": "Développer la requête complète", "Collapse query": "Réduire la requête", "Tables": "Tableaux", "New view": "Nouvelle vue", "New procedure": "Nouvelle procédure", "New function": "Nouvelle fonction", "New event": "Nouvel événement", "Edit": "Modifier", "Clone": "Cloner", "Delete": "Supprimer", "Toggle sidebar": "Basculer la barre latérale", "Adminer theme": "Thème administrateur", "Adminer is free and developed by {author}. A donation helps support its development. {donate}": "Adminer est gratuit et développé par {author}. Un don permet de soutenir son développement. {donate}" };
  const gl = { "Select": "Seleccione", "Account": "Conta", "System": "Sistema", "Light": "Luz", "Dark": "Escuro", "Language": "Linguaxe", "Theme": "Tema", "Donate": "Doa", "Log out": "Pechar sesión", "Query": "Consulta", "New ...": "Novo...", "New table": "Mesa nova", "New query": "Nova consulta", "Import": "Importar", "Export": "Exportar", "No tables in this database.": "Non hai táboas nesta base de datos.", "No matching tables.": "Non hai táboas coincidentes.", "Search databases": "Busca bases de datos", "Search tables": "Busca táboas", "Database navigation": "Navegación base de datos", "More actions": "Máis accións", "Actions": "Accións", "Create database": "Crear base de datos", "Open database {name}": "Abrir base de datos {name}", "No matching databases.": "Non hai bases de datos coincidentes.", "Databases ({count})": "Bases de datos ({count})", "Tables ({count})": "Táboas ({count})", "Logins": "Accesos", "Loading rows…": "Cargando filas...", "No rows": "Sen filas", "Showing {start}–{end} of {total} rows": "Mostrando {start}–{end} de {total} filas", "Rows per page": "Filas por páxina", "Previous page": "Páxina anterior", "Next page": "Páxina seguinte", "Table structure sections": "Seccións da estrutura da táboa", "Table": "Táboa", "Action": "Acción", "Database": "Base de datos", "Search actions and tables…": "Busca accións e táboas...", "Database:": "Base de datos:", "Select database": "Seleccione base de datos", "Browse {name}": "Explorar {name}", "Browse table {name}": "Explorar a táboa {name}", "Edit table {name}": "Editar táboa {name}", "New Row": "Nova fila", "Insert a new row": "Insira unha nova fila", "Indexes": "Índices", "Foreign keys": "Chaves estranxeiras", "Checks": "Cheques", "Triggers": "Disparadores", "No secondary indexes defined.": "Non se definiron índices secundarios.", "No foreign keys defined.": "Non se definiu ningunha chave estranxeira.", "No checks defined.": "Non se definiu ningunha comprobación.", "No triggers defined.": "Non se definiu ningún disparador.", "Manage indexes": "Xestionar índices", "Add foreign key": "Engadir chave estranxeira", "Add check": "Engadir cheque", "Add trigger": "Engadir disparador", "Columns": "Columnas", "Sort": "Ordenar", "No entries.": "Non hai entradas.", "Row count": "Conta de filas", "rows": "filas", "row": "fila", "{count} rows": "{count} filas", "{count} row": "{count} fila", "Tables per page": "Táboas por páxina", "Databases per page": "Bases de datos por páxina", "tables": "táboas", "databases": "bases de datos", "Showing {start}–{end} of {total} {unit}": "Mostrando {start}–{end} de {total} {unit}", "Page {number}": "Páxina {number}", "View": "Ver", "No tables or views in this database.": "Non hai táboas nin vistas nesta base de datos.", "Select {name}": "Selecciona {name}", "Select all tables": "Selecciona todas as táboas", "Table name": "Nome da táboa", "Database schema for {name}": "Esquema de base de datos para {name}", "Schema": "Esquema", "Open {name}": "Abrir {name}", "No databases available.": "Non hai bases de datos dispoñibles.", "Search operator": "Operador de busca", "Search across table data…": "Busca nos datos da táboa...", "Search table data": "Busca datos da táboa", "Search": "Busca", "Search…": "Busca…", "Search table": "Busca na táboa", "All columns": "Todas as columnas", "Column": "Columna", "Operator": "Operador", "Advanced": "Avanzado", "Advanced table filters": "Filtros de táboa avanzados", "Export selected rows": "Exportar filas seleccionadas", "Selected rows": "Filas seleccionadas", "Save changes": "Garda os cambios", "Click to edit value (Shift+click opens full edit form)": "Fai clic para editar o valor (Maiús+clic abre o formulario de edición completo)", "Save": "Gardar", "Cancel": "Cancelar", "Cancel editing this cell": "Cancela a edición desta cela", "No rows in this table.": "Non hai filas nesta táboa.", "Value": "Valor", "InnoDB (MySQL default)": "InnoDB (MySQL predeterminado)", "InnoDB is selected by default (MySQL-compatible storage engine). A_I selects the auto-increment column. Add at least one column before saving.": "InnoDB está seleccionado por defecto (motor de almacenamento compatible con MySQL). A_I selecciona a columna de incremento automático. Engade polo menos unha columna antes de gardar.", "Add at least one column name before saving the table.": "Engade polo menos un nome de columna antes de gardar a táboa.", "Enter SQL command…": "Introduza o comando SQL...", "SQL command": "Comando SQL", "Expand full query": "Ampliar a consulta completa", "Collapse query": "Contraer consulta", "Tables": "Táboas", "New view": "Nova vista", "New procedure": "Novo procedemento", "New function": "Nova función", "New event": "Novo evento", "Edit": "Editar", "Clone": "Clonar", "Delete": "Eliminar", "Toggle sidebar": "Alterna a barra lateral", "Adminer theme": "Tema de administrador", "Adminer is free and developed by {author}. A donation helps support its development. {donate}": "Adminer é gratuíto e desenvolvido por {author}. Unha doazón axuda a apoiar o seu desenvolvemento. {donate}" };
  const hr = { "Select": "Odaberite", "Account": "Račun", "System": "sustav", "Light": "svjetlo", "Dark": "tamno", "Language": "Jezik", "Theme": "Tema", "Donate": "Donirajte", "Log out": "Odjavi se", "Query": "Upit", "New ...": "novo...", "New table": "Novi stol", "New query": "Novi upit", "Import": "uvoz", "Export": "Izvoz", "No tables in this database.": "Nema tablica u ovoj bazi podataka.", "No matching tables.": "Nema podudarnih tablica.", "Search databases": "Pretraživanje baza podataka", "Search tables": "Pretražite tablice", "Database navigation": "Navigacija baze podataka", "More actions": "Više akcija", "Actions": "Radnje", "Create database": "Stvorite bazu podataka", "Open database {name}": "Otvorena baza podataka {name}", "No matching databases.": "Nema podudarnih baza podataka.", "Databases ({count})": "Baze podataka ({count})", "Tables ({count})": "Tablice ({count})", "Logins": "Prijave", "Loading rows…": "Učitavanje redaka...", "No rows": "Nema redova", "Showing {start}–{end} of {total} rows": "Prikaz {start}–{end} od {total} redaka", "Rows per page": "Redovi po stranici", "Previous page": "Prethodna stranica", "Next page": "Sljedeća stranica", "Table structure sections": "Odjeljci strukture tablice", "Table": "Tablica", "Action": "Akcija", "Database": "Baza podataka", "Search actions and tables…": "Radnje pretraživanja i tablice…", "Database:": "Baza podataka:", "Select database": "Odaberite bazu podataka", "Browse {name}": "Pregledaj {name}", "Browse table {name}": "Pregledaj tablicu {name}", "Edit table {name}": "Uredi tablicu {name}", "New Row": "Novi red", "Insert a new row": "Umetnite novi red", "Indexes": "Indeksi", "Foreign keys": "Strani ključevi", "Checks": "Čekovi", "Triggers": "Okidači", "No secondary indexes defined.": "Nema definiranih sekundarnih indeksa.", "No foreign keys defined.": "Nema definiranih stranih ključeva.", "No checks defined.": "Nisu definirane provjere.", "No triggers defined.": "Nema definiranih okidača.", "Manage indexes": "Upravljanje indeksima", "Add foreign key": "Dodaj strani ključ", "Add check": "Dodaj ček", "Add trigger": "Dodaj okidač", "Columns": "Stupci", "Sort": "Poredaj", "No entries.": "Nema unosa.", "Row count": "Broj redaka", "rows": "redaka", "row": "redak", "{count} rows": "{count} redaka", "{count} row": "{count} red", "Tables per page": "Tablice po stranici", "Databases per page": "Baze podataka po stranici", "tables": "stolovi", "databases": "baze podataka", "Showing {start}–{end} of {total} {unit}": "Prikaz {start}–{end} od {total} {unit}", "Page {number}": "Stranica {number}", "View": "pogled", "No tables or views in this database.": "Nema tablica ili prikaza u ovoj bazi podataka.", "Select {name}": "Odaberite {name}", "Select all tables": "Odaberite sve tablice", "Table name": "Naziv tablice", "Database schema for {name}": "Shema baze podataka za {name}", "Schema": "Shema", "Open {name}": "Otvori {name}", "No databases available.": "Nema dostupnih baza podataka.", "Search operator": "Operator pretraživanja", "Search across table data…": "Pretraživanje podataka u tablici…", "Search table data": "Pretraži podatke u tablici", "Search": "Traži", "Search…": "Traži…", "Search table": "Tablica pretraživanja", "All columns": "Svi stupci", "Column": "stupac", "Operator": "Operater", "Advanced": "Napredno", "Advanced table filters": "Napredni filteri tablice", "Export selected rows": "Izvezi odabrane retke", "Selected rows": "Odabrani redovi", "Save changes": "Spremite promjene", "Click to edit value (Shift+click opens full edit form)": "Kliknite za uređivanje vrijednosti (Shift+klik otvara puni obrazac za uređivanje)", "Save": "spremiti", "Cancel": "Odustani", "Cancel editing this cell": "Odustani od uređivanja ove ćelije", "No rows in this table.": "Nema redaka u ovoj tablici.", "Value": "Vrijednost", "InnoDB (MySQL default)": "InnoDB (zadano za MySQL)", "InnoDB is selected by default (MySQL-compatible storage engine). A_I selects the auto-increment column. Add at least one column before saving.": "InnoDB je odabran prema zadanim postavkama (mehanizam za pohranu kompatibilan s MySQL). A_I odabire stupac s automatskim povećanjem. Dodajte barem jedan stupac prije spremanja.", "Add at least one column name before saving the table.": "Dodajte barem jedan naziv stupca prije spremanja tablice.", "Enter SQL command…": "Unesite SQL naredbu…", "SQL command": "SQL naredba", "Expand full query": "Proširi cijeli upit", "Collapse query": "Sažmi upit", "Tables": "Stolovi", "New view": "Novi pogled", "New procedure": "Novi postupak", "New function": "Nova funkcija", "New event": "Novi događaj", "Edit": "Uredi", "Clone": "klon", "Delete": "Izbriši", "Toggle sidebar": "Uključi/isključi bočnu traku", "Adminer theme": "Administratorska tema", "Adminer is free and developed by {author}. A donation helps support its development. {donate}": "Administrator je besplatan i razvio ga je {author}. Donacijom se pomaže njegov razvoj. {donate}" };
  const it = { "Select": "Seleziona", "Account": "Conto", "System": "Sistema", "Light": "Luce", "Dark": "Buio", "Language": "Lingua", "Theme": "Tema", "Donate": "Dona", "Log out": "Esci", "Query": "Domanda", "New ...": "Nuovo...", "New table": "Nuovo tavolo", "New query": "Nuova interrogazione", "Import": "Importa", "Export": "Esportazione", "No tables in this database.": "Nessuna tabella in questo database.", "No matching tables.": "Nessuna tabella corrispondente.", "Search databases": "Cerca nei database", "Search tables": "Cerca tabelle", "Database navigation": "Navigazione nel database", "More actions": "Più azioni", "Actions": "Azioni", "Create database": "Crea banca dati", "Open database {name}": "Apri banca dati {name}", "No matching databases.": "Nessun database corrispondente.", "Databases ({count})": "Database ({count})", "Tables ({count})": "Tabelle ({count})", "Logins": "Accessi", "Loading rows…": "Caricamento righe…", "No rows": "Nessuna riga", "Showing {start}–{end} of {total} rows": "Sono visualizzate {start}–{end} di {total} righe", "Rows per page": "Righe per pagina", "Previous page": "Pagina precedente", "Next page": "Pagina successiva", "Table structure sections": "Sezioni della struttura della tabella", "Table": "Tabella", "Action": "Azione", "Database": "Banca dati", "Search actions and tables…": "Cerca azioni e tabelle...", "Database:": "Banca dati:", "Select database": "Seleziona banca dati", "Browse {name}": "Sfoglia {name}", "Browse table {name}": "Sfoglia la tabella {name}", "Edit table {name}": "Modifica tabella {name}", "New Row": "Nuova riga", "Insert a new row": "Inserisci una nuova riga", "Indexes": "Indici", "Foreign keys": "Chiavi esterne", "Checks": "Controlli", "Triggers": "Trigger", "No secondary indexes defined.": "Nessun indice secondario definito.", "No foreign keys defined.": "Nessuna chiave esterna definita.", "No checks defined.": "Nessun controllo definito.", "No triggers defined.": "Nessun trigger definito.", "Manage indexes": "Gestire gli indici", "Add foreign key": "Aggiungi chiave esterna", "Add check": "Aggiungi controllo", "Add trigger": "Aggiungi trigger", "Columns": "Colonne", "Sort": "Ordina", "No entries.": "Nessuna voce.", "Row count": "Conteggio delle righe", "rows": "righe", "row": "fila", "{count} rows": "{count} righe", "{count} row": "{count} riga", "Tables per page": "Tabelle per pagina", "Databases per page": "Database per pagina", "tables": "tavoli", "databases": "database", "Showing {start}–{end} of {total} {unit}": "Visualizzazione di {start}–{end} di {total} {unit}", "Page {number}": "Pagina {number}", "View": "Visualizza", "No tables or views in this database.": "Nessuna tabella o vista in questo database.", "Select {name}": "Seleziona {name}", "Select all tables": "Seleziona tutte le tabelle", "Table name": "Nome della tabella", "Database schema for {name}": "Schema del database per {name}", "Schema": "Schema", "Open {name}": "Apri {name}", "No databases available.": "Nessun database disponibile.", "Search operator": "Operatore di ricerca", "Search across table data…": "Cerca tra i dati della tabella...", "Search table data": "Cerca i dati della tabella", "Search": "Cerca", "Search…": "Cerca...", "Search table": "Tabella di ricerca", "All columns": "Tutte le colonne", "Column": "Colonna", "Operator": "Operatore", "Advanced": "Avanzato", "Advanced table filters": "Filtri tabella avanzati", "Export selected rows": "Esporta le righe selezionate", "Selected rows": "Righe selezionate", "Save changes": "Salva modifiche", "Click to edit value (Shift+click opens full edit form)": "Fare clic per modificare il valore (Maiusc+clic apre il modulo di modifica completo)", "Save": "Salva", "Cancel": "Annulla", "Cancel editing this cell": "Annulla la modifica di questa cella", "No rows in this table.": "Nessuna riga in questa tabella.", "Value": "Valore", "InnoDB (MySQL default)": "InnoDB (impostazione predefinita di MySQL)", "InnoDB is selected by default (MySQL-compatible storage engine). A_I selects the auto-increment column. Add at least one column before saving.": "Per impostazione predefinita è selezionato InnoDB (motore di archiviazione compatibile con MySQL). A_I seleziona la colonna di incremento automatico. Aggiungi almeno una colonna prima di salvare.", "Add at least one column name before saving the table.": "Aggiungi almeno un nome di colonna prima di salvare la tabella.", "Enter SQL command…": "Inserisci il comando SQL...", "SQL command": "comando SQL", "Expand full query": "Espandi la query completa", "Collapse query": "Comprimi query", "Tables": "Tabelle", "New view": "Nuova vista", "New procedure": "Nuova procedura", "New function": "Nuova funzione", "New event": "Nuovo evento", "Edit": "Modifica", "Clone": "Clonare", "Delete": "Elimina", "Toggle sidebar": "Attiva/disattiva la barra laterale", "Adminer theme": "Tema dell'amministratore", "Adminer is free and developed by {author}. A donation helps support its development. {donate}": "L'amministratore è gratuito e sviluppato da {author}. Una donazione aiuta a sostenerne lo sviluppo. {donate}" };
  const lv = { "Select": "Izvēlieties", "Account": "Konts", "System": "Sistēma", "Light": "Gaisma", "Dark": "Tumšs", "Language": "Valoda", "Theme": "Tēma", "Donate": "Ziedot", "Log out": "Atteikties", "Query": "Vaicājums", "New ...": "Jauns...", "New table": "Jauns galds", "New query": "Jauns vaicājums", "Import": "Importēt", "Export": "Eksportēt", "No tables in this database.": "Šajā datu bāzē nav nevienas tabulas.", "No matching tables.": "Nav atbilstošu tabulu.", "Search databases": "Meklēt datu bāzēs", "Search tables": "Meklēt tabulas", "Database navigation": "Navigācija datu bāzē", "More actions": "Vairāk darbību", "Actions": "Darbības", "Create database": "Izveidot datu bāzi", "Open database {name}": "Atvērt datu bāzi {name}", "No matching databases.": "Nav atbilstošu datu bāzu.", "Databases ({count})": "Datu bāzes ({count})", "Tables ({count})": "Tabulas ({count})", "Logins": "Pieteikšanās", "Loading rows…": "Notiek rindu ielāde…", "No rows": "Nav rindu", "Showing {start}–{end} of {total} rows": "Rāda {start}–{end} no {total} rindām", "Rows per page": "Rindas vienā lapā", "Previous page": "Iepriekšējā lapa", "Next page": "Nākamā lapa", "Table structure sections": "Tabulas struktūras sadaļas", "Table": "Tabula", "Action": "Darbība", "Database": "Datu bāze", "Search actions and tables…": "Meklēšanas darbības un tabulas…", "Database:": "Datu bāze:", "Select database": "Izvēlieties datu bāzi", "Browse {name}": "Pārlūkot {name}", "Browse table {name}": "Pārlūkot tabulu {name}", "Edit table {name}": "Rediģēt tabulu {name}", "New Row": "Jauna rinda", "Insert a new row": "Ievietojiet jaunu rindu", "Indexes": "Indeksi", "Foreign keys": "Ārējās atslēgas", "Checks": "Pārbaudes", "Triggers": "Trigeri", "No secondary indexes defined.": "Nav definēti sekundārie indeksi.", "No foreign keys defined.": "Ārējās atslēgas nav definētas.", "No checks defined.": "Pārbaudes nav noteiktas.", "No triggers defined.": "Nav definēti aktivizētāji.", "Manage indexes": "Pārvaldīt indeksus", "Add foreign key": "Pievienojiet ārējo atslēgu", "Add check": "Pievienojiet čeku", "Add trigger": "Pievienojiet trigeri", "Columns": "Kolonnas", "Sort": "Kārtot", "No entries.": "Nav ierakstu.", "Row count": "Rindu skaits", "rows": "rindas", "row": "rinda", "{count} rows": "{count} rindas", "{count} row": "{count} rinda", "Tables per page": "Tabulas vienā lapā", "Databases per page": "Datu bāzes katrā lapā", "tables": "tabulas", "databases": "datubāzēm", "Showing {start}–{end} of {total} {unit}": "Rāda {start}–{end} no {total} {unit}", "Page {number}": "Lapa {number}", "View": "Skatīt", "No tables or views in this database.": "Šajā datu bāzē nav tabulu vai skatu.", "Select {name}": "Izvēlieties {name}", "Select all tables": "Atlasiet visas tabulas", "Table name": "Tabulas nosaukums", "Database schema for {name}": "Datu bāzes shēma {name}", "Schema": "Shēma", "Open {name}": "Atvērt {name}", "No databases available.": "Nav pieejama neviena datubāze.", "Search operator": "Meklēšanas operators", "Search across table data…": "Meklēt tabulas datos…", "Search table data": "Meklēt tabulas datus", "Search": "Meklēt", "Search…": "Meklēt…", "Search table": "Meklēšanas tabula", "All columns": "Visas kolonnas", "Column": "Kolonna", "Operator": "Operators", "Advanced": "Papildu", "Advanced table filters": "Uzlaboti tabulas filtri", "Export selected rows": "Eksportēt atlasītās rindas", "Selected rows": "Atlasītās rindas", "Save changes": "Saglabāt izmaiņas", "Click to edit value (Shift+click opens full edit form)": "Noklikšķiniet, lai rediģētu vērtību (Shift+klikšķis atver pilnu rediģēšanas veidlapu)", "Save": "Saglabāt", "Cancel": "Atcelt", "Cancel editing this cell": "Atcelt šīs šūnas rediģēšanu", "No rows in this table.": "Šajā tabulā nav rindu.", "Value": "Vērtība", "InnoDB (MySQL default)": "InnoDB (MySQL noklusējuma)", "InnoDB is selected by default (MySQL-compatible storage engine). A_I selects the auto-increment column. Add at least one column before saving.": "InnoDB ir atlasīts pēc noklusējuma (ar MySQL saderīgs krātuves dzinējs). A_I atlasa automātiskās palielināšanas kolonnu. Pirms saglabāšanas pievienojiet vismaz vienu kolonnu.", "Add at least one column name before saving the table.": "Pirms tabulas saglabāšanas pievienojiet vismaz vienas kolonnas nosaukumu.", "Enter SQL command…": "Ievadiet SQL komandu…", "SQL command": "SQL komanda", "Expand full query": "Izvērst pilnu vaicājumu", "Collapse query": "Sakļaut vaicājumu", "Tables": "Tabulas", "New view": "Jauns skats", "New procedure": "Jauna procedūra", "New function": "Jauna funkcija", "New event": "Jauns pasākums", "Edit": "Rediģēt", "Clone": "Klonēt", "Delete": "Dzēst", "Toggle sidebar": "Pārslēgt sānjoslu", "Adminer theme": "Adminer tēma", "Adminer is free and developed by {author}. A donation helps support its development. {donate}": "Adminer ir bezmaksas, un to izstrādājis {author}. Ziedojums palīdz atbalstīt tās attīstību. {donate}" };
  const lt = { "Select": "Pasirinkite", "Account": "sąskaita", "System": "Sistema", "Light": "Šviesa", "Dark": "Tamsus", "Language": "Kalba", "Theme": "tema", "Donate": "Paaukoti", "Log out": "Atsijungti", "Query": "Užklausa", "New ...": "Naujas...", "New table": "Naujas stalas", "New query": "Nauja užklausa", "Import": "Importuoti", "Export": "Eksportuoti", "No tables in this database.": "Šioje duomenų bazėje nėra lentelių.", "No matching tables.": "Nėra atitinkamų lentelių.", "Search databases": "Ieškoti duomenų bazėse", "Search tables": "Ieškoti lentelių", "Database navigation": "Duomenų bazės naršymas", "More actions": "Daugiau veiksmų", "Actions": "Veiksmai", "Create database": "Sukurti duomenų bazę", "Open database {name}": "Atidaryti duomenų bazę {name}", "No matching databases.": "Nėra atitinkančių duomenų bazių.", "Databases ({count})": "Duomenų bazės ({count})", "Tables ({count})": "Lentelės ({count})", "Logins": "Prisijungimai", "Loading rows…": "Įkeliamos eilutės…", "No rows": "Jokių eilučių", "Showing {start}–{end} of {total} rows": "Rodoma {start}–{end} iš {total} eilučių", "Rows per page": "Eilučių puslapyje", "Previous page": "Ankstesnis puslapis", "Next page": "Kitas puslapis", "Table structure sections": "Lentelės struktūros skyriai", "Table": "Lentelė", "Action": "Veiksmas", "Database": "Duomenų bazė", "Search actions and tables…": "Ieškoti veiksmų ir lentelių…", "Database:": "Duomenų bazė:", "Select database": "Pasirinkite duomenų bazę", "Browse {name}": "Naršyti {name}", "Browse table {name}": "Naršyti lentelę {name}", "Edit table {name}": "Redaguoti lentelę {name}", "New Row": "Nauja eilutė", "Insert a new row": "Įterpti naują eilutę", "Indexes": "Indeksai", "Foreign keys": "Užsienio raktai", "Checks": "Patikros", "Triggers": "Trigeriai", "No secondary indexes defined.": "Antrinių indeksų neapibrėžta.", "No foreign keys defined.": "Jokių pašalinių raktų neapibrėžta.", "No checks defined.": "Jokių čekių neapibrėžta.", "No triggers defined.": "Jokių aktyviklių neapibrėžta.", "Manage indexes": "Tvarkyti indeksus", "Add foreign key": "Pridėti užsienio raktą", "Add check": "Pridėti čekį", "Add trigger": "Pridėti trigerį", "Columns": "Stulpeliai", "Sort": "Rūšiuoti", "No entries.": "Nėra įrašų.", "Row count": "Eilučių skaičius", "rows": "eilučių", "row": "eilė", "{count} rows": "{count} eilučių", "{count} row": "{count} eilutė", "Tables per page": "Lentelės puslapyje", "Databases per page": "Duomenų bazės puslapyje", "tables": "lenteles", "databases": "duomenų bazės", "Showing {start}–{end} of {total} {unit}": "Rodoma {start}–{end} iš {total} {unit}", "Page {number}": "Puslapis {number}", "View": "Žiūrėti", "No tables or views in this database.": "Šioje duomenų bazėje nėra lentelių ar rodinių.", "Select {name}": "Pasirinkite {name}", "Select all tables": "Pasirinkite visas lenteles", "Table name": "Lentelės pavadinimas", "Database schema for {name}": "{name} duomenų bazės schema", "Schema": "Schema", "Open {name}": "Atidaryti {name}", "No databases available.": "Nėra jokių duomenų bazių.", "Search operator": "Paieškos operatorius", "Search across table data…": "Ieškokite lentelės duomenų...", "Search table data": "Ieškoti lentelės duomenų", "Search": "Ieškoti", "Search…": "Ieškoti…", "Search table": "Paieškos lentelė", "All columns": "Visi stulpeliai", "Column": "Stulpelis", "Operator": "Operatorius", "Advanced": "Išplėstinė", "Advanced table filters": "Išplėstiniai lentelės filtrai", "Export selected rows": "Eksportuoti pasirinktas eilutes", "Selected rows": "Pasirinktos eilutės", "Save changes": "Išsaugoti pakeitimus", "Click to edit value (Shift+click opens full edit form)": "Spustelėkite norėdami redaguoti vertę (Shift + spustelėjimas atidaro visą redagavimo formą)", "Save": "Išsaugoti", "Cancel": "Atšaukti", "Cancel editing this cell": "Atšaukti šio langelio redagavimą", "No rows in this table.": "Šioje lentelėje nėra eilučių.", "Value": "Vertė", "InnoDB (MySQL default)": "InnoDB (numatytasis MySQL)", "InnoDB is selected by default (MySQL-compatible storage engine). A_I selects the auto-increment column. Add at least one column before saving.": "InnoDB yra pasirinktas pagal numatytuosius nustatymus (su MySQL suderinamas saugojimo variklis). A_I pasirenka automatinio padidinimo stulpelį. Prieš išsaugodami pridėkite bent vieną stulpelį.", "Add at least one column name before saving the table.": "Prieš išsaugodami lentelę, pridėkite bent vieną stulpelio pavadinimą.", "Enter SQL command…": "Įveskite SQL komandą…", "SQL command": "SQL komanda", "Expand full query": "Išskleisti visą užklausą", "Collapse query": "Sutraukti užklausą", "Tables": "Lentelės", "New view": "Naujas vaizdas", "New procedure": "Nauja tvarka", "New function": "Nauja funkcija", "New event": "Naujas renginys", "Edit": "Redaguoti", "Clone": "Klonuoti", "Delete": "Ištrinti", "Toggle sidebar": "Perjungti šoninę juostą", "Adminer theme": "Adminerio tema", "Adminer is free and developed by {author}. A donation helps support its development. {donate}": "Adminer yra nemokama ir sukurta {author}. Auka padeda paremti jos vystymąsi. {donate}" };
  const ro = { "Select": "Selectați", "Account": "Cont", "System": "Sistem", "Light": "Lumină", "Dark": "Întuneric", "Language": "Limba", "Theme": "Temă", "Donate": "Donează", "Log out": "Deconectați-vă", "Query": "Interogare", "New ...": "Noua...", "New table": "Masa noua", "New query": "Interogare nouă", "Import": "Import", "Export": "Exportați", "No tables in this database.": "Nu există tabele în această bază de date.", "No matching tables.": "Fără tabele care se potrivesc.", "Search databases": "Căutați baze de date", "Search tables": "Căutați în tabele", "Database navigation": "Navigare în baza de date", "More actions": "Mai multe acțiuni", "Actions": "Acțiuni", "Create database": "Creați o bază de date", "Open database {name}": "Deschide baza de date {name}", "No matching databases.": "Nu există baze de date potrivite.", "Databases ({count})": "Baze de date ({count})", "Tables ({count})": "Tabele ({count})", "Logins": "Conectări", "Loading rows…": "Se încarcă rândurile...", "No rows": "Fără rânduri", "Showing {start}–{end} of {total} rows": "Se afișează {start}–{end} din {total} rânduri", "Rows per page": "Rânduri pe pagină", "Previous page": "Pagina anterioară", "Next page": "Pagina următoare", "Table structure sections": "Structura tabelului secțiuni", "Table": "Tabelul", "Action": "Acțiune", "Database": "Baza de date", "Search actions and tables…": "Căutați acțiuni și tabele...", "Database:": "Baza de date:", "Select database": "Selectați baza de date", "Browse {name}": "Răsfoiți {name}", "Browse table {name}": "Răsfoiți tabelul {name}", "Edit table {name}": "Editați tabelul {name}", "New Row": "Rând nou", "Insert a new row": "Introduceți un rând nou", "Indexes": "Indici", "Foreign keys": "Chei străine", "Checks": "Cecuri", "Triggers": "Declanșatoare", "No secondary indexes defined.": "Nu sunt definiți indici secundari.", "No foreign keys defined.": "Nu au fost definite chei externe.", "No checks defined.": "Nu au fost definite controale.", "No triggers defined.": "Nu au fost definite declanșatoare.", "Manage indexes": "Gestionați indici", "Add foreign key": "Adăugați o cheie străină", "Add check": "Adăugați cec", "Add trigger": "Adăugați declanșator", "Columns": "Coloane", "Sort": "Sortează", "No entries.": "Fără intrări.", "Row count": "Număr de rânduri", "rows": "rânduri", "row": "rând", "{count} rows": "{count} rânduri", "{count} row": "{count} rând", "Tables per page": "Tabele pe pagină", "Databases per page": "Baze de date pe pagină", "tables": "mesele", "databases": "baze de date", "Showing {start}–{end} of {total} {unit}": "Se afișează {start}–{end} din {total} {unit}", "Page {number}": "Pagina {number}", "View": "Vedeți", "No tables or views in this database.": "Nu există tabele sau vizualizări în această bază de date.", "Select {name}": "Selectați {name}", "Select all tables": "Selectați toate tabelele", "Table name": "Numele tabelului", "Database schema for {name}": "Schema bazei de date pentru {name}", "Schema": "Schema", "Open {name}": "Deschide {name}", "No databases available.": "Nu există baze de date disponibile.", "Search operator": "Operator de căutare", "Search across table data…": "Căutați în datele din tabel...", "Search table data": "Căutați datele din tabel", "Search": "Caută", "Search…": "Cauta...", "Search table": "Căutați în tabel", "All columns": "Toate coloanele", "Column": "Coloana", "Operator": "Operator", "Advanced": "Avansat", "Advanced table filters": "Filtre avansate de tabel", "Export selected rows": "Exportați rândurile selectate", "Selected rows": "Rândurile selectate", "Save changes": "Salvați modificările", "Click to edit value (Shift+click opens full edit form)": "Faceți clic pentru a edita valoarea (Shift+clic deschide formularul de editare complet)", "Save": "Salvați", "Cancel": "Anulează", "Cancel editing this cell": "Anulați editarea acestei celule", "No rows in this table.": "Nu există rânduri în acest tabel.", "Value": "Valoare", "InnoDB (MySQL default)": "InnoDB (MySQL implicit)", "InnoDB is selected by default (MySQL-compatible storage engine). A_I selects the auto-increment column. Add at least one column before saving.": "InnoDB este selectat implicit (motor de stocare compatibil MySQL). A_I selectează coloana de auto-incrementare. Adăugați cel puțin o coloană înainte de a salva.", "Add at least one column name before saving the table.": "Adăugați cel puțin un nume de coloană înainte de a salva tabelul.", "Enter SQL command…": "Introduceți comanda SQL...", "SQL command": "Comanda SQL", "Expand full query": "Extindeți interogarea completă", "Collapse query": "Restrângeți interogarea", "Tables": "Mesele", "New view": "Vedere nouă", "New procedure": "Procedura noua", "New function": "Funcție nouă", "New event": "Eveniment nou", "Edit": "Editați", "Clone": "Clonează", "Delete": "Ștergeți", "Toggle sidebar": "Comutați bara laterală", "Adminer theme": "Tema de administrator", "Adminer is free and developed by {author}. A donation helps support its development. {donate}": "Adminer este gratuit și dezvoltat de {author}. O donație ajută la susținerea acesteia. {donate}" };
  const hu = { "Select": "Válassza ki", "Account": "fiók", "System": "Rendszer", "Light": "Fény", "Dark": "Sötét", "Language": "Nyelv", "Theme": "téma", "Donate": "Adományozni", "Log out": "Jelentkezzen ki", "Query": "Lekérdezés", "New ...": "Új...", "New table": "Új asztal", "New query": "Új lekérdezés", "Import": "Importálás", "Export": "Exportálás", "No tables in this database.": "Nincsenek táblák ebben az adatbázisban.", "No matching tables.": "Nincsenek megfelelő táblázatok.", "Search databases": "Keresés adatbázisokban", "Search tables": "Táblázatok keresése", "Database navigation": "Adatbázis navigáció", "More actions": "További műveletek", "Actions": "Akciók", "Create database": "Adatbázis létrehozása", "Open database {name}": "Adatbázis megnyitása {name}", "No matching databases.": "Nincsenek megfelelő adatbázisok.", "Databases ({count})": "Adatbázisok ({count})", "Tables ({count})": "Táblázatok ({count})", "Logins": "Bejelentkezések", "Loading rows…": "Sorok betöltése…", "No rows": "Nincsenek sorok", "Showing {start}–{end} of {total} rows": "{total} sorból {start}–{end}", "Rows per page": "Sorok oldalanként", "Previous page": "Előző oldal", "Next page": "Következő oldal", "Table structure sections": "Táblázat szerkezeti szakaszok", "Table": "táblázat", "Action": "Akció", "Database": "Adatbázis", "Search actions and tables…": "Műveletek és táblázatok keresése…", "Database:": "Adatbázis:", "Select database": "Válassza ki az adatbázist", "Browse {name}": "Tallózás {name}", "Browse table {name}": "Táblázat böngészése {name}", "Edit table {name}": "táblázat szerkesztése {name}", "New Row": "Új sor", "Insert a new row": "Új sor beszúrása", "Indexes": "Indexek", "Foreign keys": "Idegen kulcsok", "Checks": "Ellenőrzések", "Triggers": "Kiváltók", "No secondary indexes defined.": "Nincsenek meghatározva másodlagos indexek.", "No foreign keys defined.": "Nincsenek megadva idegen kulcsok.", "No checks defined.": "Nincsenek meghatározott ellenőrzések.", "No triggers defined.": "Nincsenek meghatározva triggerek.", "Manage indexes": "Indexek kezelése", "Add foreign key": "Adjon hozzá idegen kulcsot", "Add check": "Adjon hozzá csekket", "Add trigger": "Indító hozzáadása", "Columns": "Oszlopok", "Sort": "Rendezés", "No entries.": "Nincs bejegyzés.", "Row count": "Sorok száma", "rows": "sorokat", "row": "sor", "{count} rows": "{count} sor", "{count} row": "{count} sor", "Tables per page": "Táblázatok oldalanként", "Databases per page": "Adatbázisok oldalanként", "tables": "táblázatok", "databases": "adatbázisok", "Showing {start}–{end} of {total} {unit}": "{total} {unit} {start}–{end} megjelenítése", "Page {number}": "oldal {number}", "View": "Megtekintés", "No tables or views in this database.": "Nincsenek táblázatok vagy nézetek ebben az adatbázisban.", "Select {name}": "Válassza a {name}", "Select all tables": "Válassza ki az összes táblázatot", "Table name": "A táblázat neve", "Database schema for {name}": "Adatbázisséma ehhez: {name}", "Schema": "Séma", "Open {name}": "Megnyitás {name}", "No databases available.": "Nem állnak rendelkezésre adatbázisok.", "Search operator": "Keresési operátor", "Search across table data…": "Keresés a táblázat adatai között…", "Search table data": "Táblázatadatok keresése", "Search": "Keresés", "Search…": "Keresés…", "Search table": "Keresés táblázat", "All columns": "Minden oszlop", "Column": "oszlop", "Operator": "Üzemeltető", "Advanced": "Haladó", "Advanced table filters": "Fejlett táblázatszűrők", "Export selected rows": "A kijelölt sorok exportálása", "Selected rows": "Kijelölt sorok", "Save changes": "Módosítások mentése", "Click to edit value (Shift+click opens full edit form)": "Kattintson az érték szerkesztéséhez (Shift+kattintás megnyitja a teljes szerkesztési űrlapot)", "Save": "Mentés", "Cancel": "Mégse", "Cancel editing this cell": "A cella szerkesztésének megszakítása", "No rows in this table.": "Ebben a táblázatban nincsenek sorok.", "Value": "Érték", "InnoDB (MySQL default)": "InnoDB (alapértelmezett MySQL)", "InnoDB is selected by default (MySQL-compatible storage engine). A_I selects the auto-increment column. Add at least one column before saving.": "Az InnoDB alapértelmezés szerint van kiválasztva (MySQL-kompatibilis tárolómotor). A_I kiválasztja az automatikus növekedés oszlopát. Mentés előtt adjon hozzá legalább egy oszlopot.", "Add at least one column name before saving the table.": "A táblázat mentése előtt adjon hozzá legalább egy oszlopnevet.", "Enter SQL command…": "Írja be az SQL parancsot…", "SQL command": "SQL parancs", "Expand full query": "A teljes lekérdezés kibontása", "Collapse query": "Lekérdezés összecsukása", "Tables": "Táblázatok", "New view": "Új nézet", "New procedure": "Új eljárás", "New function": "Új funkció", "New event": "Új esemény", "Edit": "Szerkesztés", "Clone": "Klón", "Delete": "Törölje", "Toggle sidebar": "Oldalsáv váltása", "Adminer theme": "Adminer téma", "Adminer is free and developed by {author}. A donation helps support its development. {donate}": "Az Adminer ingyenes, és a {author} fejlesztette. Egy adomány segíti a fejlődését. {donate}" };
  const nl = { "Select": "Selecteer", "Account": "Rekening", "System": "Systeem", "Light": "Licht", "Dark": "Donker", "Language": "Taal", "Theme": "Thema", "Donate": "Doneer", "Log out": "Uitloggen", "Query": "Vraag", "New ...": "Nieuw...", "New table": "Nieuwe tafel", "New query": "Nieuwe zoekopdracht", "Import": "Importeren", "Export": "Exporteren", "No tables in this database.": "Geen tabellen in deze database.", "No matching tables.": "Geen bijpassende tafels.", "Search databases": "Zoek databases", "Search tables": "Zoek tabellen", "Database navigation": "Databasenavigatie", "More actions": "Meer acties", "Actions": "Acties", "Create database": "Database maken", "Open database {name}": "Database openen {name}", "No matching databases.": "Geen overeenkomende databases.", "Databases ({count})": "Databases ({count})", "Tables ({count})": "Tabellen ({count})", "Logins": "Inloggen", "Loading rows…": "Rijen laden…", "No rows": "Geen rijen", "Showing {start}–{end} of {total} rows": "Toont {start}–{end} van {total} rijen", "Rows per page": "Rijen per pagina", "Previous page": "Vorige pagina", "Next page": "Volgende pagina", "Table structure sections": "Tabelstructuursecties", "Table": "Tafel", "Action": "Actie", "Database": "Database", "Search actions and tables…": "Zoekacties en tabellen…", "Database:": "Database:", "Select database": "Selecteer databank", "Browse {name}": "Blader door {name}", "Browse table {name}": "Blader door tabel {name}", "Edit table {name}": "Tabel bewerken {name}", "New Row": "Nieuwe rij", "Insert a new row": "Voeg een nieuwe rij in", "Indexes": "Indexen", "Foreign keys": "Buitenlandse sleutels", "Checks": "Cheques", "Triggers": "Triggers", "No secondary indexes defined.": "Er zijn geen secundaire indexen gedefinieerd.", "No foreign keys defined.": "Geen externe sleutels gedefinieerd.", "No checks defined.": "Geen cheques gedefinieerd.", "No triggers defined.": "Geen triggers gedefinieerd.", "Manage indexes": "Beheer indexen", "Add foreign key": "Voeg een externe sleutel toe", "Add check": "Cheque toevoegen", "Add trigger": "Trigger toevoegen", "Columns": "Kolommen", "Sort": "Sorteren", "No entries.": "Geen vermeldingen.", "Row count": "Aantal rijen", "rows": "rijen", "row": "rij", "{count} rows": "{count} rijen", "{count} row": "{count} rij", "Tables per page": "Tabellen per pagina", "Databases per page": "Databases per pagina", "tables": "tafels", "databases": "databases", "Showing {start}–{end} of {total} {unit}": "Toont {start}–{end} van {total} {unit}", "Page {number}": "Pagina {number}", "View": "Bekijk", "No tables or views in this database.": "Geen tabellen of weergaven in deze database.", "Select {name}": "Selecteer {name}", "Select all tables": "Selecteer alle tabellen", "Table name": "Tabelnaam", "Database schema for {name}": "Databaseschema voor {name}", "Schema": "Schema", "Open {name}": "Open {name}", "No databases available.": "Geen databases beschikbaar.", "Search operator": "Zoekoperator", "Search across table data…": "Zoeken in tabelgegevens…", "Search table data": "Zoek tabelgegevens", "Search": "Zoeken", "Search…": "Zoek…", "Search table": "Zoek tabel", "All columns": "Alle kolommen", "Column": "Kolom", "Operator": "Exploitant", "Advanced": "Geavanceerd", "Advanced table filters": "Geavanceerde tabelfilters", "Export selected rows": "Geselecteerde rijen exporteren", "Selected rows": "Geselecteerde rijen", "Save changes": "Wijzigingen opslaan", "Click to edit value (Shift+click opens full edit form)": "Klik om de waarde te bewerken (Shift+klik opent het volledige bewerkingsformulier)", "Save": "Opslaan", "Cancel": "Annuleer", "Cancel editing this cell": "Annuleer het bewerken van deze cel", "No rows in this table.": "Geen rijen in deze tabel.", "Value": "Waarde", "InnoDB (MySQL default)": "InnoDB (MySQL-standaard)", "InnoDB is selected by default (MySQL-compatible storage engine). A_I selects the auto-increment column. Add at least one column before saving.": "InnoDB is standaard geselecteerd (MySQL-compatibele opslagengine). A_I selecteert de kolom voor automatisch verhogen. Voeg ten minste één kolom toe voordat u opslaat.", "Add at least one column name before saving the table.": "Voeg ten minste één kolomnaam toe voordat u de tabel opslaat.", "Enter SQL command…": "Voer een SQL-opdracht in...", "SQL command": "SQL-opdracht", "Expand full query": "Vouw de volledige zoekopdracht uit", "Collapse query": "Zoekopdracht samenvouwen", "Tables": "Tafels", "New view": "Nieuwe weergave", "New procedure": "Nieuwe procedure", "New function": "Nieuwe functie", "New event": "Nieuw evenement", "Edit": "Bewerken", "Clone": "Kloon", "Delete": "Verwijderen", "Toggle sidebar": "Zijbalk schakelen", "Adminer theme": "Beheerder thema", "Adminer is free and developed by {author}. A donation helps support its development. {donate}": "Beheerder is gratis en ontwikkeld door {author}. Een donatie ondersteunt de ontwikkeling ervan. {donate}" };
  const no = { "Select": "Velg", "Account": "Konto", "System": "System", "Light": "Lys", "Dark": "Mørkt", "Language": "Språk", "Theme": "Tema", "Donate": "Doner", "Log out": "Logg ut", "Query": "Søk", "New ...": "Ny...", "New table": "Nytt bord", "New query": "Ny forespørsel", "Import": "Importer", "Export": "Eksporter", "No tables in this database.": "Ingen tabeller i denne databasen.", "No matching tables.": "Ingen matchende tabeller.", "Search databases": "Søk i databaser", "Search tables": "Søk i tabeller", "Database navigation": "Database navigering", "More actions": "Flere handlinger", "Actions": "Handlinger", "Create database": "Opprett database", "Open database {name}": "Åpne database {name}", "No matching databases.": "Ingen samsvarende databaser.", "Databases ({count})": "Databaser ({count})", "Tables ({count})": "Tabeller ({count})", "Logins": "Pålogginger", "Loading rows…": "Laster inn rader …", "No rows": "Ingen rader", "Showing {start}–{end} of {total} rows": "Viser {start}–{end} av {total} rader", "Rows per page": "Rader per side", "Previous page": "Forrige side", "Next page": "Neste side", "Table structure sections": "Tabellstrukturseksjoner", "Table": "Tabell", "Action": "Handling", "Database": "Database", "Search actions and tables…": "Søk etter handlinger og tabeller...", "Database:": "Database:", "Select database": "Velg database", "Browse {name}": "Bla gjennom {name}", "Browse table {name}": "Bla gjennom tabellen {name}", "Edit table {name}": "Rediger tabell {name}", "New Row": "Ny rad", "Insert a new row": "Sett inn en ny rad", "Indexes": "Indekser", "Foreign keys": "Fremmednøkler", "Checks": "Sjekker", "Triggers": "Utløsere", "No secondary indexes defined.": "Ingen sekundære indekser definert.", "No foreign keys defined.": "Ingen fremmednøkler definert.", "No checks defined.": "Ingen sjekker definert.", "No triggers defined.": "Ingen utløsere definert.", "Manage indexes": "Administrer indekser", "Add foreign key": "Legg til fremmednøkkel", "Add check": "Legg til sjekk", "Add trigger": "Legg til trigger", "Columns": "Kolonner", "Sort": "Sorter", "No entries.": "Ingen oppføringer.", "Row count": "Antall rader", "rows": "rader", "row": "rad", "{count} rows": "{count} rader", "{count} row": "{count} rad", "Tables per page": "Tabeller per side", "Databases per page": "Databaser per side", "tables": "tabeller", "databases": "databaser", "Showing {start}–{end} of {total} {unit}": "Viser {start}–{end} av {total} {unit}", "Page {number}": "Side {number}", "View": "Visning", "No tables or views in this database.": "Ingen tabeller eller visninger i denne databasen.", "Select {name}": "Velg {name}", "Select all tables": "Velg alle tabeller", "Table name": "Tabellnavn", "Database schema for {name}": "Databaseskjema for {name}", "Schema": "Skjema", "Open {name}": "Åpne {name}", "No databases available.": "Ingen databaser tilgjengelig.", "Search operator": "Søkeoperatør", "Search across table data…": "Søk på tvers av tabelldata …", "Search table data": "Søk i tabelldata", "Search": "Søk", "Search…": "Søk...", "Search table": "Søk i tabellen", "All columns": "Alle kolonner", "Column": "Kolonne", "Operator": "Operatør", "Advanced": "Avansert", "Advanced table filters": "Avanserte tabellfiltre", "Export selected rows": "Eksporter valgte rader", "Selected rows": "Valgte rader", "Save changes": "Lagre endringer", "Click to edit value (Shift+click opens full edit form)": "Klikk for å redigere verdi (Shift+klikk åpner hele redigeringsskjemaet)", "Save": "Lagre", "Cancel": "Avbryt", "Cancel editing this cell": "Avbryt redigering av denne cellen", "No rows in this table.": "Ingen rader i denne tabellen.", "Value": "Verdi", "InnoDB (MySQL default)": "InnoDB (MySQL standard)", "InnoDB is selected by default (MySQL-compatible storage engine). A_I selects the auto-increment column. Add at least one column before saving.": "InnoDB er valgt som standard (MySQL-kompatibel lagringsmotor). A_I velger kolonnen for automatisk økning. Legg til minst én kolonne før du lagrer.", "Add at least one column name before saving the table.": "Legg til minst ett kolonnenavn før du lagrer tabellen.", "Enter SQL command…": "Skriv inn SQL-kommando...", "SQL command": "SQL kommando", "Expand full query": "Utvid hele søket", "Collapse query": "Skjul søket", "Tables": "Tabeller", "New view": "Ny utsikt", "New procedure": "Ny prosedyre", "New function": "Ny funksjon", "New event": "Ny begivenhet", "Edit": "Rediger", "Clone": "Klone", "Delete": "Slett", "Toggle sidebar": "Bytt sidefelt", "Adminer theme": "Administrator-tema", "Adminer is free and developed by {author}. A donation helps support its development. {donate}": "Adminer er gratis og utviklet av {author}. En donasjon er med på å støtte utviklingen. {donate}" };
  const uz = { "Select": "Tanlang", "Account": "Hisob", "System": "Tizim", "Light": "Nur", "Dark": "Qorong'i", "Language": "Til", "Theme": "Mavzu", "Donate": "Xayriya qiling", "Log out": "Chiqish", "Query": "So'rov", "New ...": "Yangi ...", "New table": "Yangi stol", "New query": "Yangi so'rov", "Import": "Import", "Export": "Eksport", "No tables in this database.": "Ushbu ma'lumotlar bazasida jadvallar mavjud emas.", "No matching tables.": "Mos jadvallar yo'q.", "Search databases": "Ma'lumotlar bazalarini qidirish", "Search tables": "Jadvallarni qidirish", "Database navigation": "Ma'lumotlar bazasi navigatsiyasi", "More actions": "Ko'proq harakatlar", "Actions": "Harakatlar", "Create database": "Ma'lumotlar bazasini yaratish", "Open database {name}": "Maʼlumotlar bazasini ochish {name}", "No matching databases.": "Mos keladigan maʼlumotlar bazalari yoʻq.", "Databases ({count})": "Ma'lumotlar bazalari ({count})", "Tables ({count})": "Jadvallar ({count})", "Logins": "Kirish", "Loading rows…": "Qatorlar yuklanmoqda…", "No rows": "Qator yo'q", "Showing {start}–{end} of {total} rows": "{total} qatordan {start}–{end} tasi koʻrsatilmoqda", "Rows per page": "Har bir sahifadagi qatorlar", "Previous page": "Oldingi sahifa", "Next page": "Keyingi sahifa", "Table structure sections": "Jadval strukturasi bo'limlari", "Table": "Jadval", "Action": "Harakat", "Database": "Ma'lumotlar bazasi", "Search actions and tables…": "Qidiruv amallari va jadvallar…", "Database:": "Ma'lumotlar bazasi:", "Select database": "Ma'lumotlar bazasini tanlang", "Browse {name}": "Ko‘rib chiqish {name}", "Browse table {name}": "Jadvalni koʻrish {name}", "Edit table {name}": "Jadvalni tahrirlash {name}", "New Row": "Yangi qator", "Insert a new row": "Yangi qator kiriting", "Indexes": "Indekslar", "Foreign keys": "Chet el kalitlari", "Checks": "Tekshiruvlar", "Triggers": "Triggerlar", "No secondary indexes defined.": "Ikkilamchi indekslar aniqlanmagan.", "No foreign keys defined.": "Chet el kalitlari aniqlanmagan.", "No checks defined.": "Hech qanday tekshiruv belgilanmagan.", "No triggers defined.": "Hech qanday trigger aniqlanmagan.", "Manage indexes": "Indekslarni boshqarish", "Add foreign key": "Chet el kalitini qo'shing", "Add check": "Chek qo'shing", "Add trigger": "Trigger qo'shing", "Columns": "Ustunlar", "Sort": "Saralash", "No entries.": "Yo'q.", "Row count": "Qatorlar soni", "rows": "qatorlar", "row": "qator", "{count} rows": "{count} qator", "{count} row": "{count} qator", "Tables per page": "Har bir sahifa uchun jadvallar", "Databases per page": "Har bir sahifa uchun ma'lumotlar bazalari", "tables": "jadvallar", "databases": "ma'lumotlar bazalari", "Showing {start}–{end} of {total} {unit}": "{start}–{end} / {total} {unit} koʻrsatilmoqda", "Page {number}": "Sahifa {number}", "View": "Ko‘rish", "No tables or views in this database.": "Ushbu ma'lumotlar bazasida jadvallar yoki ko'rinishlar yo'q.", "Select {name}": "{name} ni tanlang", "Select all tables": "Barcha jadvallarni tanlang", "Table name": "Jadval nomi", "Database schema for {name}": "{name} uchun maʼlumotlar bazasi sxemasi", "Schema": "Sxema", "Open {name}": "{name}ni ochish", "No databases available.": "Maʼlumotlar bazalari mavjud emas.", "Search operator": "Qidiruv operatori", "Search across table data…": "Jadval maʼlumotlari boʻyicha qidirish…", "Search table data": "Jadval ma'lumotlarini qidirish", "Search": "Qidiruv", "Search…": "Qidiruv…", "Search table": "Qidiruv jadvali", "All columns": "Barcha ustunlar", "Column": "Ustun", "Operator": "Operator", "Advanced": "Murakkab", "Advanced table filters": "Kengaytirilgan jadval filtrlari", "Export selected rows": "Tanlangan qatorlarni eksport qilish", "Selected rows": "Tanlangan qatorlar", "Save changes": "O'zgarishlarni saqlang", "Click to edit value (Shift+click opens full edit form)": "Qiymatni tahrirlash uchun bosing (Shift + bosish to'liq tahrir shaklini ochadi)", "Save": "Saqlash", "Cancel": "Bekor qilish", "Cancel editing this cell": "Ushbu katakchani tahrirlashni bekor qiling", "No rows in this table.": "Bu jadvalda qatorlar yoʻq.", "Value": "Qiymat", "InnoDB (MySQL default)": "InnoDB (MySQL standarti)", "InnoDB is selected by default (MySQL-compatible storage engine). A_I selects the auto-increment column. Add at least one column before saving.": "InnoDB sukut bo'yicha tanlanadi (MySQL-mos saqlash mexanizmi). A_I avtomatik o'sish ustunini tanlaydi. Saqlashdan oldin kamida bitta ustun qo'shing.", "Add at least one column name before saving the table.": "Jadvalni saqlashdan oldin kamida bitta ustun nomini qo'shing.", "Enter SQL command…": "SQL buyrug'ini kiriting…", "SQL command": "SQL buyrug'i", "Expand full query": "Toʻliq soʻrovni kengaytirish", "Collapse query": "So‘rovni yig‘ish", "Tables": "Jadvallar", "New view": "Yangi ko'rinish", "New procedure": "Yangi tartib", "New function": "Yangi funksiya", "New event": "Yangi voqea", "Edit": "Tahrirlash", "Clone": "Klonlash", "Delete": "Oʻchirish", "Toggle sidebar": "Yon panelni almashtirish", "Adminer theme": "Administrator mavzusi", "Adminer is free and developed by {author}. A donation helps support its development. {donate}": "Adminer bepul va {author} tomonidan ishlab chiqilgan. Xayriya uning rivojlanishiga yordam beradi. {donate}" };
  const pl = { "Select": "Wybierz", "Account": "Konto", "System": "Systemu", "Light": "Światło", "Dark": "Ciemny", "Language": "Język", "Theme": "Motyw", "Donate": "Przekaż darowiznę", "Log out": "Wyloguj się", "Query": "Zapytanie", "New ...": "Nowy...", "New table": "Nowy stół", "New query": "Nowe zapytanie", "Import": "Importuj", "Export": "Eksportuj", "No tables in this database.": "Brak tabel w tej bazie danych.", "No matching tables.": "Brak pasujących tabel.", "Search databases": "Przeszukaj bazy danych", "Search tables": "Przeszukaj tabele", "Database navigation": "Nawigacja w bazie danych", "More actions": "Więcej akcji", "Actions": "Działania", "Create database": "Utwórz bazę danych", "Open database {name}": "Otwórz bazę danych {name}", "No matching databases.": "Brak pasujących baz danych.", "Databases ({count})": "Bazy danych ({count})", "Tables ({count})": "Tabele ({count})", "Logins": "Logowania", "Loading rows…": "Ładowanie wierszy…", "No rows": "Żadnych rzędów", "Showing {start}–{end} of {total} rows": "Wyświetlanie {start}–{end} z {total} wierszy", "Rows per page": "Wiersze na stronę", "Previous page": "Poprzednia strona", "Next page": "Następna strona", "Table structure sections": "Sekcje struktury tabeli", "Table": "Stół", "Action": "Akcja", "Database": "Baza danych", "Search actions and tables…": "Wyszukaj akcje i tabele…", "Database:": "Baza danych:", "Select database": "Wybierz bazę danych", "Browse {name}": "Przeglądaj {name}", "Browse table {name}": "Przeglądaj tabelę {name}", "Edit table {name}": "Edytuj tabelę {name}", "New Row": "Nowy rząd", "Insert a new row": "Wstaw nowy wiersz", "Indexes": "Indeksy", "Foreign keys": "Klucze obce", "Checks": "Kontrole", "Triggers": "Wyzwalacze", "No secondary indexes defined.": "Nie zdefiniowano indeksów wtórnych.", "No foreign keys defined.": "Nie zdefiniowano kluczy obcych.", "No checks defined.": "Nie zdefiniowano żadnych kontroli.", "No triggers defined.": "Nie zdefiniowano wyzwalaczy.", "Manage indexes": "Zarządzaj indeksami", "Add foreign key": "Dodaj klucz obcy", "Add check": "Dodaj czek", "Add trigger": "Dodaj wyzwalacz", "Columns": "Kolumny", "Sort": "Sortuj", "No entries.": "Brak wpisów.", "Row count": "Liczba wierszy", "rows": "rzędy", "row": "rząd", "{count} rows": "{count} wierszy", "{count} row": "{count} wiersz", "Tables per page": "Tabele na stronę", "Databases per page": "Bazy danych na stronę", "tables": "stoły", "databases": "bazy danych", "Showing {start}–{end} of {total} {unit}": "Wyświetlanie {start}–{end} z {total} {unit}", "Page {number}": "Strona {number}", "View": "Zobacz", "No tables or views in this database.": "Brak tabel i widoków w tej bazie danych.", "Select {name}": "Wybierz {name}", "Select all tables": "Wybierz wszystkie tabele", "Table name": "Nazwa tabeli", "Database schema for {name}": "Schemat bazy danych dla {name}", "Schema": "Schemat", "Open {name}": "Otwórz {name}", "No databases available.": "Brak dostępnych baz danych.", "Search operator": "Operator wyszukiwania", "Search across table data…": "Przeszukaj dane w tabeli…", "Search table data": "Wyszukaj dane w tabeli", "Search": "Szukaj", "Search…": "Szukaj…", "Search table": "Tabela wyszukiwania", "All columns": "Wszystkie kolumny", "Column": "Kolumna", "Operator": "Operatora", "Advanced": "Zaawansowane", "Advanced table filters": "Zaawansowane filtry tabel", "Export selected rows": "Eksportuj wybrane wiersze", "Selected rows": "Wybrane wiersze", "Save changes": "Zapisz zmiany", "Click to edit value (Shift+click opens full edit form)": "Kliknij, aby edytować wartość (Shift+kliknięcie otwiera pełny formularz edycji)", "Save": "Zapisz", "Cancel": "Anuluj", "Cancel editing this cell": "Anuluj edycję tej komórki", "No rows in this table.": "Brak wierszy w tej tabeli.", "Value": "Wartość", "InnoDB (MySQL default)": "InnoDB (domyślnie MySQL)", "InnoDB is selected by default (MySQL-compatible storage engine). A_I selects the auto-increment column. Add at least one column before saving.": "Domyślnie wybrany jest InnoDB (silnik pamięci zgodny z MySQL). A_I wybiera kolumnę automatycznego zwiększania. Przed zapisaniem dodaj co najmniej jedną kolumnę.", "Add at least one column name before saving the table.": "Przed zapisaniem tabeli dodaj co najmniej jedną nazwę kolumny.", "Enter SQL command…": "Wprowadź polecenie SQL…", "SQL command": "Polecenie SQL", "Expand full query": "Rozwiń pełne zapytanie", "Collapse query": "Zwiń zapytanie", "Tables": "Stoły", "New view": "Nowy widok", "New procedure": "Nowa procedura", "New function": "Nowa funkcja", "New event": "Nowe wydarzenie", "Edit": "Edytuj", "Clone": "Klon", "Delete": "Usuń", "Toggle sidebar": "Przełącz pasek boczny", "Adminer theme": "Temat administratora", "Adminer is free and developed by {author}. A donation helps support its development. {donate}": "Administrator jest darmowy i opracowany przez {author}. Darowizna pomaga wspierać jej rozwój. {donate}" };
  const pt = { "Select": "Selecione", "Account": "Conta", "System": "Sistema", "Light": "Luz", "Dark": "Escuro", "Language": "Idioma", "Theme": "Tema", "Donate": "Doe", "Log out": "Sair", "Query": "Consulta", "New ...": "Novo ...", "New table": "Nova tabela", "New query": "Nova consulta", "Import": "Importar", "Export": "Exportar", "No tables in this database.": "Não há tabelas neste banco de dados.", "No matching tables.": "Nenhuma tabela correspondente.", "Search databases": "Pesquisar bancos de dados", "Search tables": "Pesquisar tabelas", "Database navigation": "Navegação no banco de dados", "More actions": "Mais ações", "Actions": "Ações", "Create database": "Criar banco de dados", "Open database {name}": "Banco de dados aberto {name}", "No matching databases.": "Nenhum banco de dados correspondente.", "Databases ({count})": "Bancos de dados ({count})", "Tables ({count})": "Tabelas ({count})", "Logins": "Logins", "Loading rows…": "Carregando linhas…", "No rows": "Nenhuma linha", "Showing {start}–{end} of {total} rows": "Mostrando {start}–{end} de {total} linhas", "Rows per page": "Linhas por página", "Previous page": "Página anterior", "Next page": "Próxima página", "Table structure sections": "Seções de estrutura de tabela", "Table": "Mesa", "Action": "Ação", "Database": "Banco de dados", "Search actions and tables…": "Pesquisar ações e tabelas…", "Database:": "Banco de dados:", "Select database": "Selecione banco de dados", "Browse {name}": "Navegar {name}", "Browse table {name}": "Navegar na tabela {name}", "Edit table {name}": "Editar tabela {name}", "New Row": "Nova linha", "Insert a new row": "Inserir uma nova linha", "Indexes": "Índices", "Foreign keys": "Chaves estrangeiras", "Checks": "Cheques", "Triggers": "Gatilhos", "No secondary indexes defined.": "Nenhum índice secundário definido.", "No foreign keys defined.": "Nenhuma chave estrangeira definida.", "No checks defined.": "Nenhuma verificação definida.", "No triggers defined.": "Nenhum gatilho definido.", "Manage indexes": "Gerenciar índices", "Add foreign key": "Adicionar chave estrangeira", "Add check": "Adicionar cheque", "Add trigger": "Adicionar gatilho", "Columns": "Colunas", "Sort": "Classificar", "No entries.": "Nenhuma entrada.", "Row count": "Contagem de linhas", "rows": "linhas", "row": "linha", "{count} rows": "{count} linhas", "{count} row": "{count} linha", "Tables per page": "Tabelas por página", "Databases per page": "Bancos de dados por página", "tables": "tabelas", "databases": "bancos de dados", "Showing {start}–{end} of {total} {unit}": "Mostrando {start}–{end} de {total} {unit}", "Page {number}": "Página {number}", "View": "Ver", "No tables or views in this database.": "Nenhuma tabela ou visualização neste banco de dados.", "Select {name}": "Selecione {name}", "Select all tables": "Selecione todas as tabelas", "Table name": "Nome da tabela", "Database schema for {name}": "Esquema de banco de dados para {name}", "Schema": "Esquema", "Open {name}": "Abra {name}", "No databases available.": "Nenhum banco de dados disponível.", "Search operator": "Operador de pesquisa", "Search across table data…": "Pesquisar nos dados da tabela…", "Search table data": "Pesquisar dados da tabela", "Search": "Pesquisar", "Search…": "Pesquisar…", "Search table": "Tabela de pesquisa", "All columns": "Todas as colunas", "Column": "Coluna", "Operator": "Operador", "Advanced": "Avançado", "Advanced table filters": "Filtros de tabela avançados", "Export selected rows": "Exportar linhas selecionadas", "Selected rows": "Linhas selecionadas", "Save changes": "Salvar alterações", "Click to edit value (Shift+click opens full edit form)": "Clique para editar o valor (Shift+clique abre o formulário de edição completo)", "Save": "Salvar", "Cancel": "Cancelar", "Cancel editing this cell": "Cancelar a edição desta célula", "No rows in this table.": "Não há linhas nesta tabela.", "Value": "Valor", "InnoDB (MySQL default)": "InnoDB (padrão MySQL)", "InnoDB is selected by default (MySQL-compatible storage engine). A_I selects the auto-increment column. Add at least one column before saving.": "InnoDB é selecionado por padrão (mecanismo de armazenamento compatível com MySQL). A_I seleciona a coluna de incremento automático. Adicione pelo menos uma coluna antes de salvar.", "Add at least one column name before saving the table.": "Adicione pelo menos um nome de coluna antes de salvar a tabela.", "Enter SQL command…": "Digite o comando SQL…", "SQL command": "Comando SQL", "Expand full query": "Expandir consulta completa", "Collapse query": "Recolher consulta", "Tables": "Tabelas", "New view": "Nova visualização", "New procedure": "Novo procedimento", "New function": "Nova função", "New event": "Novo evento", "Edit": "Editar", "Clone": "Clonar", "Delete": "Excluir", "Toggle sidebar": "Alternar barra lateral", "Adminer theme": "Tema do administrador", "Adminer is free and developed by {author}. A donation helps support its development. {donate}": "Adminer é gratuito e desenvolvido por {author}. Uma doação ajuda a apoiar o seu desenvolvimento. {donate}" };
  const sk = { "Select": "Vyberte", "Account": "účtu", "System": "Systém", "Light": "Svetlo", "Dark": "Tmavý", "Language": "Jazyk", "Theme": "Téma", "Donate": "Darovať", "Log out": "Odhláste sa", "Query": "Dopyt", "New ...": "Nové...", "New table": "Nový stôl", "New query": "Nový dopyt", "Import": "Importovať", "Export": "Exportovať", "No tables in this database.": "V tejto databáze nie sú žiadne tabuľky.", "No matching tables.": "Žiadne zodpovedajúce tabuľky.", "Search databases": "Vyhľadávajte v databázach", "Search tables": "Vyhľadajte tabuľky", "Database navigation": "Navigácia v databáze", "More actions": "Viac akcií", "Actions": "Akcie", "Create database": "Vytvorte databázu", "Open database {name}": "Otvoriť databázu {name}", "No matching databases.": "Žiadne zodpovedajúce databázy.", "Databases ({count})": "Databázy ({count})", "Tables ({count})": "Tabuľky ({count})", "Logins": "Prihlásenia", "Loading rows…": "Načítavajú sa riadky…", "No rows": "Žiadne riadky", "Showing {start}–{end} of {total} rows": "Zobrazuje sa {start}–{end} z {total} riadkov", "Rows per page": "Počet riadkov na stránku", "Previous page": "Predchádzajúca strana", "Next page": "Ďalšia strana", "Table structure sections": "Sekcie štruktúry tabuľky", "Table": "Tabuľka", "Action": "Akcia", "Database": "Databáza", "Search actions and tables…": "Hľadať akcie a tabuľky…", "Database:": "Databáza:", "Select database": "Vyberte databázu", "Browse {name}": "Prehliadať {name}", "Browse table {name}": "Prehliadať tabuľku {name}", "Edit table {name}": "Upraviť tabuľku {name}", "New Row": "Nový riadok", "Insert a new row": "Vložte nový riadok", "Indexes": "Indexy", "Foreign keys": "Cudzie kľúče", "Checks": "Kontroly", "Triggers": "Spúšťače", "No secondary indexes defined.": "Nie sú definované žiadne sekundárne indexy.", "No foreign keys defined.": "Nie sú definované žiadne cudzie kľúče.", "No checks defined.": "Nie sú definované žiadne kontroly.", "No triggers defined.": "Nie sú definované žiadne spúšťače.", "Manage indexes": "Spravovať indexy", "Add foreign key": "Pridajte cudzí kľúč", "Add check": "Pridať šek", "Add trigger": "Pridať spúšťač", "Columns": "Stĺpce", "Sort": "Triediť", "No entries.": "Žiadne záznamy.", "Row count": "Počet riadkov", "rows": "riadkov", "row": "riadok", "{count} rows": "{count} riadkov", "{count} row": "{count} riadok", "Tables per page": "Tabuľky na stranu", "Databases per page": "Databázy na stránku", "tables": "tabuľky", "databases": "databázy", "Showing {start}–{end} of {total} {unit}": "Zobrazuje sa {start}–{end} z {total} {unit}", "Page {number}": "Strana {number}", "View": "Zobraziť", "No tables or views in this database.": "V tejto databáze nie sú žiadne tabuľky ani zobrazenia.", "Select {name}": "Vyberte {name}", "Select all tables": "Vyberte všetky tabuľky", "Table name": "Názov tabuľky", "Database schema for {name}": "Schéma databázy pre {name}", "Schema": "Schéma", "Open {name}": "Otvoriť {name}", "No databases available.": "Nie sú dostupné žiadne databázy.", "Search operator": "Operátor vyhľadávania", "Search across table data…": "Hľadať v údajoch tabuľky…", "Search table data": "Vyhľadajte údaje v tabuľke", "Search": "Hľadať", "Search…": "Hľadať…", "Search table": "Prehľadávať tabuľku", "All columns": "Všetky stĺpce", "Column": "Stĺpec", "Operator": "Operátor", "Advanced": "Pokročilé", "Advanced table filters": "Pokročilé filtre tabuliek", "Export selected rows": "Exportovať vybraté riadky", "Selected rows": "Vybrané riadky", "Save changes": "Uložiť zmeny", "Click to edit value (Shift+click opens full edit form)": "Kliknutím upravíte hodnotu (Shift+kliknutie otvorí celý formulár úprav)", "Save": "Uložiť", "Cancel": "Zrušiť", "Cancel editing this cell": "Zrušiť úpravu tejto bunky", "No rows in this table.": "V tejto tabuľke nie sú žiadne riadky.", "Value": "Hodnota", "InnoDB (MySQL default)": "InnoDB (predvolené MySQL)", "InnoDB is selected by default (MySQL-compatible storage engine). A_I selects the auto-increment column. Add at least one column before saving.": "V predvolenom nastavení je vybratá InnoDB (úložný mechanizmus kompatibilný s MySQL). A_I vyberie stĺpec automatického zvýšenia. Pred uložením pridajte aspoň jeden stĺpec.", "Add at least one column name before saving the table.": "Pred uložením tabuľky pridajte aspoň jeden názov stĺpca.", "Enter SQL command…": "Zadajte príkaz SQL…", "SQL command": "SQL príkaz", "Expand full query": "Rozbaliť celý dotaz", "Collapse query": "Zbaliť dopyt", "Tables": "Tabuľky", "New view": "Nový pohľad", "New procedure": "Nový postup", "New function": "Nová funkcia", "New event": "Nová udalosť", "Edit": "Upraviť", "Clone": "Klonovať", "Delete": "Odstrániť", "Toggle sidebar": "Prepnúť bočný panel", "Adminer theme": "Téma správcu", "Adminer is free and developed by {author}. A donation helps support its development. {donate}": "Adminer je bezplatný a vyvinutý spoločnosťou {author}. Dar pomáha podporiť jeho rozvoj. {donate}" };
  const sl = { "Select": "Izberite", "Account": "Račun", "System": "Sistem", "Light": "Svetloba", "Dark": "Temno", "Language": "Jezik", "Theme": "Tema", "Donate": "Donirajte", "Log out": "Odjava", "Query": "Poizvedba", "New ...": "novo...", "New table": "Nova miza", "New query": "Nova poizvedba", "Import": "Uvozi", "Export": "Izvozi", "No tables in this database.": "V tej zbirki podatkov ni tabel.", "No matching tables.": "Ni ustreznih tabel.", "Search databases": "Iskanje podatkovnih baz", "Search tables": "Iskanje tabel", "Database navigation": "Krmarjenje po bazi podatkov", "More actions": "Več dejanj", "Actions": "Dejanja", "Create database": "Ustvari bazo podatkov", "Open database {name}": "Odprta zbirka podatkov {name}", "No matching databases.": "Ni ustreznih baz podatkov.", "Databases ({count})": "Baze podatkov ({count})", "Tables ({count})": "Tabele ({count})", "Logins": "prijave", "Loading rows…": "Nalaganje vrstic …", "No rows": "Brez vrstic", "Showing {start}–{end} of {total} rows": "Prikaz {start}–{end} od {total} vrstic", "Rows per page": "Vrstic na stran", "Previous page": "Prejšnja stran", "Next page": "Naslednja stran", "Table structure sections": "Razdelki strukture tabele", "Table": "Tabela", "Action": "Akcija", "Database": "Baza podatkov", "Search actions and tables…": "Iskalna dejanja in tabele ...", "Database:": "Baza podatkov:", "Select database": "Izberite bazo podatkov", "Browse {name}": "Prebrskaj {name}", "Browse table {name}": "Prebrskaj tabelo {name}", "Edit table {name}": "Uredi tabelo {name}", "New Row": "Nova vrstica", "Insert a new row": "Vstavite novo vrstico", "Indexes": "Indeksi", "Foreign keys": "Tuji ključi", "Checks": "Čeki", "Triggers": "Sprožilci", "No secondary indexes defined.": "Določen ni noben sekundarni indeks.", "No foreign keys defined.": "Ni določenih tujih ključev.", "No checks defined.": "Ni določenih preverjanj.", "No triggers defined.": "Ni določenih sprožilcev.", "Manage indexes": "Upravljanje indeksov", "Add foreign key": "Dodajte tuji ključ", "Add check": "Dodaj ček", "Add trigger": "Dodaj sprožilec", "Columns": "Stolpci", "Sort": "Razvrsti", "No entries.": "Brez vnosov.", "Row count": "Število vrstic", "rows": "vrstice", "row": "vrstica", "{count} rows": "{count} vrstic", "{count} row": "{count} vrstica", "Tables per page": "Tabele na stran", "Databases per page": "Baze podatkov na stran", "tables": "mize", "databases": "baze podatkov", "Showing {start}–{end} of {total} {unit}": "Prikaz {start}–{end} od {total} {unit}", "Page {number}": "stran {number}", "View": "Pogled", "No tables or views in this database.": "V tej zbirki podatkov ni tabel ali pogledov.", "Select {name}": "Izberite {name}", "Select all tables": "Izberite vse tabele", "Table name": "Ime tabele", "Database schema for {name}": "Shema zbirke podatkov za {name}", "Schema": "Shema", "Open {name}": "Odpri {name}", "No databases available.": "Baze podatkov niso na voljo.", "Search operator": "Operator iskanja", "Search across table data…": "Išči po podatkih tabele ...", "Search table data": "Iskanje podatkov tabele", "Search": "Iskanje", "Search…": "Iskanje ...", "Search table": "Iskalna tabela", "All columns": "Vsi stolpci", "Column": "Stolpec", "Operator": "Operater", "Advanced": "Napredno", "Advanced table filters": "Napredni filtri tabel", "Export selected rows": "Izvozi izbrane vrstice", "Selected rows": "Izbrane vrstice", "Save changes": "Shranite spremembe", "Click to edit value (Shift+click opens full edit form)": "Kliknite za urejanje vrednosti (Shift+klik odpre celoten obrazec za urejanje)", "Save": "Shrani", "Cancel": "Prekliči", "Cancel editing this cell": "Prekliči urejanje te celice", "No rows in this table.": "V tej tabeli ni vrstic.", "Value": "Vrednost", "InnoDB (MySQL default)": "InnoDB (privzeto MySQL)", "InnoDB is selected by default (MySQL-compatible storage engine). A_I selects the auto-increment column. Add at least one column before saving.": "InnoDB je privzeto izbran (mehanizam za shranjevanje, združljiv z MySQL). A_I izbere stolpec za samodejno povečanje. Pred shranjevanjem dodajte vsaj en stolpec.", "Add at least one column name before saving the table.": "Pred shranjevanjem tabele dodajte vsaj eno ime stolpca.", "Enter SQL command…": "Vnesite ukaz SQL ...", "SQL command": "SQL ukaz", "Expand full query": "Razširi celotno poizvedbo", "Collapse query": "Strni poizvedbo", "Tables": "Mize", "New view": "Nov pogled", "New procedure": "Nov postopek", "New function": "Nova funkcija", "New event": "Nov dogodek", "Edit": "Uredi", "Clone": "Kloniraj", "Delete": "Izbriši", "Toggle sidebar": "Preklop stranske vrstice", "Adminer theme": "Skrbniška tema", "Adminer is free and developed by {author}. A donation helps support its development. {donate}": "Administrator je brezplačen in ga je razvil {author}. Donacija pomaga podpirati njegov razvoj. {donate}" };
  const fi = { "Select": "Valitse", "Account": "Tili", "System": "Järjestelmä", "Light": "Kevyt", "Dark": "Tumma", "Language": "Kieli", "Theme": "Teema", "Donate": "Lahjoita", "Log out": "Kirjaudu ulos", "Query": "Kysely", "New ...": "Uusi...", "New table": "Uusi pöytä", "New query": "Uusi kysely", "Import": "Tuo", "Export": "Vie", "No tables in this database.": "Tässä tietokannassa ei ole taulukoita.", "No matching tables.": "Ei vastaavia pöytiä.", "Search databases": "Hae tietokannoista", "Search tables": "Etsi taulukoita", "Database navigation": "Tietokannassa navigointi", "More actions": "Lisää toimintoja", "Actions": "Toiminnot", "Create database": "Luo tietokanta", "Open database {name}": "Avaa tietokanta {name}", "No matching databases.": "Ei vastaavia tietokantoja.", "Databases ({count})": "Tietokannat ({count})", "Tables ({count})": "Taulukot ({count})", "Logins": "Kirjautumiset", "Loading rows…": "Ladataan rivejä…", "No rows": "Ei rivejä", "Showing {start}–{end} of {total} rows": "Näytetään {start}–{end} / {total} riviä", "Rows per page": "Rivit per sivu", "Previous page": "Edellinen sivu", "Next page": "Seuraava sivu", "Table structure sections": "Taulukon rakenneosat", "Table": "Taulukko", "Action": "Toiminta", "Database": "Tietokanta", "Search actions and tables…": "Hakutoiminnot ja taulukot…", "Database:": "Tietokanta:", "Select database": "Valitse tietokanta", "Browse {name}": "Selaa {name}", "Browse table {name}": "Selaa taulukkoa {name}", "Edit table {name}": "Muokkaa taulukkoa {name}", "New Row": "Uusi rivi", "Insert a new row": "Lisää uusi rivi", "Indexes": "Indeksit", "Foreign keys": "Vieraat avaimet", "Checks": "Tarkastukset", "Triggers": "Liipaisimet", "No secondary indexes defined.": "Toissijaisia indeksejä ei ole määritetty.", "No foreign keys defined.": "Vieraita avaimia ei ole määritetty.", "No checks defined.": "Ei määriteltyjä shekkejä.", "No triggers defined.": "Ei määritettyjä laukaisimia.", "Manage indexes": "Hallitse indeksejä", "Add foreign key": "Lisää vierasavain", "Add check": "Lisää sekki", "Add trigger": "Lisää laukaisin", "Columns": "Sarakkeet", "Sort": "Lajittele", "No entries.": "Ei merkintöjä.", "Row count": "Rivien määrä", "rows": "rivit", "row": "rivi", "{count} rows": "{count} riviä", "{count} row": "{count} rivi", "Tables per page": "Taulukot per sivu", "Databases per page": "Tietokannat per sivu", "tables": "taulukoita", "databases": "tietokannat", "Showing {start}–{end} of {total} {unit}": "Näytetään {start}–{end} / {total} {unit}", "Page {number}": "Sivu {number}", "View": "Näytä", "No tables or views in this database.": "Tässä tietokannassa ei ole taulukoita tai näkymiä.", "Select {name}": "Valitse {name}", "Select all tables": "Valitse kaikki taulukot", "Table name": "Taulukon nimi", "Database schema for {name}": "Tietokantaskeema kohteelle {name}", "Schema": "Kaavio", "Open {name}": "Avaa {name}", "No databases available.": "Tietokantoja ei ole saatavilla.", "Search operator": "Hakuoperaattori", "Search across table data…": "Hae taulukon tiedoista…", "Search table data": "Hae taulukon tietoja", "Search": "Etsi", "Search…": "Hae…", "Search table": "Hakutaulukko", "All columns": "Kaikki sarakkeet", "Column": "Sarake", "Operator": "Operaattori", "Advanced": "Edistynyt", "Advanced table filters": "Kehittyneet taulukkosuodattimet", "Export selected rows": "Vie valitut rivit", "Selected rows": "Valitut rivit", "Save changes": "Tallenna muutokset", "Click to edit value (Shift+click opens full edit form)": "Muokkaa arvoa napsauttamalla (Vaihto+napsautus avaa koko muokkauslomakkeen)", "Save": "Tallenna", "Cancel": "Peruuta", "Cancel editing this cell": "Peruuta tämän solun muokkaaminen", "No rows in this table.": "Tässä taulukossa ei ole rivejä.", "Value": "Arvo", "InnoDB (MySQL default)": "InnoDB (MySQL-oletus)", "InnoDB is selected by default (MySQL-compatible storage engine). A_I selects the auto-increment column. Add at least one column before saving.": "InnoDB on oletuksena valittuna (MySQL-yhteensopiva tallennuskone). A_I valitsee automaattisen lisäyksen sarakkeen. Lisää vähintään yksi sarake ennen tallentamista.", "Add at least one column name before saving the table.": "Lisää vähintään yksi sarakkeen nimi ennen taulukon tallentamista.", "Enter SQL command…": "Anna SQL-komento…", "SQL command": "SQL-komento", "Expand full query": "Laajenna koko kysely", "Collapse query": "Tiivistä kysely", "Tables": "Taulukot", "New view": "Uusi näkymä", "New procedure": "Uusi menettelytapa", "New function": "Uusi toiminto", "New event": "Uusi tapahtuma", "Edit": "Muokkaa", "Clone": "Klooni", "Delete": "Poista", "Toggle sidebar": "Vaihda sivupalkki", "Adminer theme": "Adminer teema", "Adminer is free and developed by {author}. A donation helps support its development. {donate}": "Adminer on ilmainen ja sen on kehittänyt {author}. Lahjoitus auttaa tukemaan sen kehitystä. {donate}" };
  const sv = { "Select": "Välj", "Account": "konto", "System": "System", "Light": "Ljus", "Dark": "Mörkt", "Language": "Språk", "Theme": "Tema", "Donate": "Donera", "Log out": "Logga ut", "Query": "Fråga", "New ...": "Ny...", "New table": "Nytt bord", "New query": "Ny fråga", "Import": "Importera", "Export": "Exportera", "No tables in this database.": "Inga tabeller i denna databas.", "No matching tables.": "Inga matchande tabeller.", "Search databases": "Sök i databaser", "Search tables": "Sök tabeller", "Database navigation": "Databasnavigering", "More actions": "Fler åtgärder", "Actions": "Åtgärder", "Create database": "Skapa databas", "Open database {name}": "Öppna databas {name}", "No matching databases.": "Inga matchande databaser.", "Databases ({count})": "Databaser ({count})", "Tables ({count})": "Tabeller ({count})", "Logins": "Inloggningar", "Loading rows…": "Laddar rader...", "No rows": "Inga rader", "Showing {start}–{end} of {total} rows": "Visar {start}–{end} av {total} rader", "Rows per page": "Rader per sida", "Previous page": "Föregående sida", "Next page": "Nästa sida", "Table structure sections": "Tabellstruktursektioner", "Table": "Tabell", "Action": "Åtgärd", "Database": "Databas", "Search actions and tables…": "Sök efter åtgärder och tabeller...", "Database:": "Databas:", "Select database": "Välj databas", "Browse {name}": "Bläddra {name}", "Browse table {name}": "Bläddra i tabell {name}", "Edit table {name}": "Redigera tabell {name}", "New Row": "Ny rad", "Insert a new row": "Infoga en ny rad", "Indexes": "Index", "Foreign keys": "Främmande nycklar", "Checks": "Checkar", "Triggers": "Utlösare", "No secondary indexes defined.": "Inga sekundära index definierade.", "No foreign keys defined.": "Inga främmande nycklar definierade.", "No checks defined.": "Inga kontroller definierade.", "No triggers defined.": "Inga utlösare definierade.", "Manage indexes": "Hantera index", "Add foreign key": "Lägg till främmande nyckel", "Add check": "Lägg till bock", "Add trigger": "Lägg till trigger", "Columns": "Kolumner", "Sort": "Sortera", "No entries.": "Inga poster.", "Row count": "Antal rader", "rows": "rader", "row": "rad", "{count} rows": "{count} rader", "{count} row": "{count} rad", "Tables per page": "Tabeller per sida", "Databases per page": "Databaser per sida", "tables": "tabeller", "databases": "databaser", "Showing {start}–{end} of {total} {unit}": "Visar {start}–{end} av {total} {unit}", "Page {number}": "Sida {number}", "View": "Visa", "No tables or views in this database.": "Inga tabeller eller vyer i denna databas.", "Select {name}": "Välj {name}", "Select all tables": "Välj alla tabeller", "Table name": "Tabellnamn", "Database schema for {name}": "Databasschema för {name}", "Schema": "Schema", "Open {name}": "Öppna {name}", "No databases available.": "Inga databaser tillgängliga.", "Search operator": "Sökoperatör", "Search across table data…": "Sök i tabelldata...", "Search table data": "Sök tabelldata", "Search": "Sök", "Search…": "Sök...", "Search table": "Sök tabell", "All columns": "Alla kolumner", "Column": "Kolumn", "Operator": "Operatör", "Advanced": "Avancerat", "Advanced table filters": "Avancerade tabellfilter", "Export selected rows": "Exportera markerade rader", "Selected rows": "Valda rader", "Save changes": "Spara ändringar", "Click to edit value (Shift+click opens full edit form)": "Klicka för att redigera värde (Skift+klick öppnar fullständigt redigeringsformulär)", "Save": "Spara", "Cancel": "Avbryt", "Cancel editing this cell": "Avbryt redigering av denna cell", "No rows in this table.": "Inga rader i den här tabellen.", "Value": "Värde", "InnoDB (MySQL default)": "InnoDB (MySQL standard)", "InnoDB is selected by default (MySQL-compatible storage engine). A_I selects the auto-increment column. Add at least one column before saving.": "InnoDB är valt som standard (MySQL-kompatibel lagringsmotor). A_I väljer kolumnen för automatisk ökning. Lägg till minst en kolumn innan du sparar.", "Add at least one column name before saving the table.": "Lägg till minst ett kolumnnamn innan du sparar tabellen.", "Enter SQL command…": "Ange SQL-kommando...", "SQL command": "SQL kommando", "Expand full query": "Utöka hela frågan", "Collapse query": "Komprimera frågan", "Tables": "Tabeller", "New view": "Ny vy", "New procedure": "Nytt förfarande", "New function": "Ny funktion", "New event": "Nytt evenemang", "Edit": "Redigera", "Clone": "Klona", "Delete": "Ta bort", "Toggle sidebar": "Växla sidofältet", "Adminer theme": "Administratörstema", "Adminer is free and developed by {author}. A donation helps support its development. {donate}": "Adminer är gratis och utvecklad av {author}. En donation hjälper till att stödja dess utveckling. {donate}" };
  const vi = { "Select": "chọn", "Account": "Tài khoản", "System": "Hệ thống", "Light": "Ánh sáng", "Dark": "Tối", "Language": "Ngôn ngữ", "Theme": "chủ đề", "Donate": "Đóng góp", "Log out": "Đăng xuất", "Query": "Truy vấn", "New ...": "Mới ...", "New table": "Bảng mới", "New query": "Truy vấn mới", "Import": "Nhập khẩu", "Export": "Xuất khẩu", "No tables in this database.": "Không có bảng trong cơ sở dữ liệu này.", "No matching tables.": "Không có bảng phù hợp.", "Search databases": "Tìm kiếm cơ sở dữ liệu", "Search tables": "Tìm kiếm bảng", "Database navigation": "Điều hướng cơ sở dữ liệu", "More actions": "Thêm hành động", "Actions": "hành động", "Create database": "Tạo cơ sở dữ liệu", "Open database {name}": "Mở cơ sở dữ liệu {name}", "No matching databases.": "Không có cơ sở dữ liệu phù hợp.", "Databases ({count})": "Cơ sở dữ liệu ({count})", "Tables ({count})": "Bảng ({count})", "Logins": "Đăng nhập", "Loading rows…": "Đang tải hàng…", "No rows": "Không có hàng", "Showing {start}–{end} of {total} rows": "Hiển thị {start}–{end} trong số {total} hàng", "Rows per page": "Hàng trên mỗi trang", "Previous page": "Trang trước", "Next page": "Trang tiếp theo", "Table structure sections": "Phần cấu trúc bảng", "Table": "Bảng", "Action": "hành động", "Database": "Cơ sở dữ liệu", "Search actions and tables…": "Hành động tìm kiếm và bảng…", "Database:": "Cơ sở dữ liệu:", "Select database": "Chọn cơ sở dữ liệu", "Browse {name}": "Duyệt qua {name}", "Browse table {name}": "Duyệt bảng {name}", "Edit table {name}": "Chỉnh sửa bảng {name}", "New Row": "Hàng mới", "Insert a new row": "Chèn một hàng mới", "Indexes": "Chỉ mục", "Foreign keys": "Khóa ngoại", "Checks": "Séc", "Triggers": "Trình kích hoạt", "No secondary indexes defined.": "Không có chỉ mục phụ nào được xác định.", "No foreign keys defined.": "Không có khóa ngoại được xác định.", "No checks defined.": "Không có kiểm tra được xác định.", "No triggers defined.": "Không có trình kích hoạt nào được xác định.", "Manage indexes": "Quản lý chỉ mục", "Add foreign key": "Thêm khóa ngoại", "Add check": "Thêm séc", "Add trigger": "Thêm trình kích hoạt", "Columns": "Cột", "Sort": "Sắp xếp", "No entries.": "Không có mục nào.", "Row count": "Số hàng", "rows": "hàng", "row": "hàng", "{count} rows": "{count} hàng", "{count} row": "{count} hàng", "Tables per page": "Bảng trên mỗi trang", "Databases per page": "Cơ sở dữ liệu trên mỗi trang", "tables": "bàn", "databases": "cơ sở dữ liệu", "Showing {start}–{end} of {total} {unit}": "Đang hiển thị {start}–{end} của {total} {unit}", "Page {number}": "Trang {number}", "View": "Xem", "No tables or views in this database.": "Không có bảng hoặc dạng xem nào trong cơ sở dữ liệu này.", "Select {name}": "Chọn {name}", "Select all tables": "Chọn tất cả các bảng", "Table name": "Tên bảng", "Database schema for {name}": "Lược đồ cơ sở dữ liệu cho {name}", "Schema": "Lược đồ", "Open {name}": "Mở {name}", "No databases available.": "Không có cơ sở dữ liệu có sẵn.", "Search operator": "Toán tử tìm kiếm", "Search across table data…": "Tìm kiếm trên dữ liệu bảng…", "Search table data": "Tìm kiếm dữ liệu bảng", "Search": "Tìm kiếm", "Search…": "Tìm kiếm…", "Search table": "Bảng tìm kiếm", "All columns": "Tất cả các cột", "Column": "Cột", "Operator": "Toán tử", "Advanced": "Nâng cao", "Advanced table filters": "Bộ lọc bảng nâng cao", "Export selected rows": "Xuất các hàng đã chọn", "Selected rows": "Hàng đã chọn", "Save changes": "Lưu thay đổi", "Click to edit value (Shift+click opens full edit form)": "Bấm để chỉnh sửa giá trị (Shift+click sẽ mở biểu mẫu chỉnh sửa đầy đủ)", "Save": "Lưu", "Cancel": "Hủy bỏ", "Cancel editing this cell": "Hủy chỉnh sửa ô này", "No rows in this table.": "Không có hàng nào trong bảng này.", "Value": "Giá trị", "InnoDB (MySQL default)": "InnoDB (mặc định của MySQL)", "InnoDB is selected by default (MySQL-compatible storage engine). A_I selects the auto-increment column. Add at least one column before saving.": "InnoDB được chọn theo mặc định (công cụ lưu trữ tương thích với MySQL). A_I chọn cột tăng tự động. Thêm ít nhất một cột trước khi lưu.", "Add at least one column name before saving the table.": "Thêm ít nhất một tên cột trước khi lưu bảng.", "Enter SQL command…": "Nhập lệnh SQL…", "SQL command": "Lệnh SQL", "Expand full query": "Mở rộng truy vấn đầy đủ", "Collapse query": "Thu gọn truy vấn", "Tables": "Bàn", "New view": "Chế độ xem mới", "New procedure": "Thủ tục mới", "New function": "Chức năng mới", "New event": "Sự kiện mới", "Edit": "Chỉnh sửa", "Clone": "bản sao", "Delete": "Xóa", "Toggle sidebar": "Chuyển đổi thanh bên", "Adminer theme": "Chủ đề quản trị viên", "Adminer is free and developed by {author}. A donation helps support its development. {donate}": "Quản trị viên là miễn phí và được phát triển bởi {author}. Một khoản đóng góp giúp hỗ trợ sự phát triển của nó. {donate}" };
  const tr = { "Select": "Seç", "Account": "Hesap", "System": "Sistem", "Light": "Işık", "Dark": "Karanlık", "Language": "Dil", "Theme": "Tema", "Donate": "Bağış yap", "Log out": "Oturumu kapat", "Query": "Sorgu", "New ...": "Yeni ...", "New table": "Yeni tablo", "New query": "Yeni sorgu", "Import": "İthalat", "Export": "İhracat", "No tables in this database.": "Bu veritabanında tablo yok.", "No matching tables.": "Eşleşen tablo yok.", "Search databases": "Veritabanlarında arama yapın", "Search tables": "Tablolarda ara", "Database navigation": "Veritabanında gezinme", "More actions": "Daha fazla işlem", "Actions": "Eylemler", "Create database": "Veritabanı oluştur", "Open database {name}": "Veritabanını aç {name}", "No matching databases.": "Eşleşen veri tabanı yok.", "Databases ({count})": "Veritabanları ({count})", "Tables ({count})": "Tablolar ({count})", "Logins": "Girişler", "Loading rows…": "Satırlar yükleniyor…", "No rows": "Satır yok", "Showing {start}–{end} of {total} rows": "{total} satırın {start}–{end}'i gösteriliyor", "Rows per page": "Sayfa başına satır", "Previous page": "Önceki sayfa", "Next page": "Sonraki sayfa", "Table structure sections": "Tablo yapısı bölümleri", "Table": "Tablo", "Action": "Eylem", "Database": "Veritabanı", "Search actions and tables…": "Eylemleri ve tabloları arayın…", "Database:": "Veritabanı:", "Select database": "Veritabanını seçin", "Browse {name}": "{name}'a göz at", "Browse table {name}": "Tabloya göz atın {name}", "Edit table {name}": "Tabloyu düzenle {name}", "New Row": "Yeni Satır", "Insert a new row": "Yeni bir satır ekle", "Indexes": "Dizinler", "Foreign keys": "Yabancı anahtarlar", "Checks": "Çekler", "Triggers": "Tetikleyiciler", "No secondary indexes defined.": "Tanımlanmış ikincil dizin yok.", "No foreign keys defined.": "Tanımlanmış yabancı anahtar yok.", "No checks defined.": "Tanımlanmış kontrol yok.", "No triggers defined.": "Tanımlanmış tetikleyici yok.", "Manage indexes": "Dizinleri yönet", "Add foreign key": "Yabancı anahtar ekle", "Add check": "Çek ekle", "Add trigger": "Tetikleyici ekle", "Columns": "Sütunlar", "Sort": "Sırala", "No entries.": "Giriş yok.", "Row count": "Satır sayısı", "rows": "satırlar", "row": "sıra", "{count} rows": "{count} satır", "{count} row": "{count} satır", "Tables per page": "Sayfa başına tablolar", "Databases per page": "Sayfa başına veritabanları", "tables": "tablolar", "databases": "veritabanları", "Showing {start}–{end} of {total} {unit}": "{start}–{end} / {total} {unit} gösteriliyor", "Page {number}": "Sayfa {number}", "View": "Görüntüle", "No tables or views in this database.": "Bu veritabanında tablo veya görünüm yok.", "Select {name}": "{name}'ı seçin", "Select all tables": "Tüm tabloları seç", "Table name": "Tablo adı", "Database schema for {name}": "{name} için veritabanı şeması", "Schema": "Şema", "Open {name}": "{name}'ı aç", "No databases available.": "Kullanılabilir veri tabanı yok.", "Search operator": "Arama operatörü", "Search across table data…": "Tablo verilerinde arama yapın…", "Search table data": "Tablo verilerini arayın", "Search": "Ara", "Search…": "Ara…", "Search table": "Arama tablosu", "All columns": "Tüm sütunlar", "Column": "Sütun", "Operator": "Operatör", "Advanced": "Gelişmiş", "Advanced table filters": "Gelişmiş tablo filtreleri", "Export selected rows": "Seçilen satırları dışa aktar", "Selected rows": "Seçilen satırlar", "Save changes": "Değişiklikleri kaydet", "Click to edit value (Shift+click opens full edit form)": "Değeri düzenlemek için tıklayın (Shift+tıklama tam düzenleme formunu açar)", "Save": "Kaydet", "Cancel": "İptal", "Cancel editing this cell": "Bu hücreyi düzenlemeyi iptal et", "No rows in this table.": "Bu tabloda satır yok.", "Value": "Değer", "InnoDB (MySQL default)": "InnoDB (MySQL varsayılanı)", "InnoDB is selected by default (MySQL-compatible storage engine). A_I selects the auto-increment column. Add at least one column before saving.": "InnoDB varsayılan olarak seçilidir (MySQL uyumlu depolama motoru). A_I otomatik artış sütununu seçer. Kaydetmeden önce en az bir sütun ekleyin.", "Add at least one column name before saving the table.": "Tabloyu kaydetmeden önce en az bir sütun adı ekleyin.", "Enter SQL command…": "SQL komutunu girin…", "SQL command": "SQL komutu", "Expand full query": "Tam sorguyu genişlet", "Collapse query": "Sorguyu daralt", "Tables": "Tablolar", "New view": "Yeni görünüm", "New procedure": "Yeni prosedür", "New function": "Yeni işlev", "New event": "Yeni etkinlik", "Edit": "Düzenle", "Clone": "Klon", "Delete": "Sil", "Toggle sidebar": "Kenar çubuğunu aç/kapat", "Adminer theme": "Yönetici teması", "Adminer is free and developed by {author}. A donation helps support its development. {donate}": "Adminer ücretsizdir ve {author} tarafından geliştirilmiştir. Bağış, gelişiminin desteklenmesine yardımcı olur. {donate}" };
  const bg = { "Select": "Изберете", "Account": "акаунт", "System": "система", "Light": "светлина", "Dark": "Тъмно", "Language": "език", "Theme": "Тема", "Donate": "Дарете", "Log out": "Излезте", "Query": "Запитване", "New ...": "Нов...", "New table": "Нова маса", "New query": "Нова заявка", "Import": "Импортиране", "Export": "Експортиране", "No tables in this database.": "Няма таблици в тази база данни.", "No matching tables.": "Няма съответстващи таблици.", "Search databases": "Търсене в бази данни", "Search tables": "Търсене на таблици", "Database navigation": "Навигация в база данни", "More actions": "Още действия", "Actions": "Действия", "Create database": "Създайте база данни", "Open database {name}": "Отворена база данни {name}", "No matching databases.": "Няма съответстващи бази данни.", "Databases ({count})": "Бази данни ({count})", "Tables ({count})": "Маси ({count})", "Logins": "Влизания", "Loading rows…": "Редовете се зареждат...", "No rows": "Без редове", "Showing {start}–{end} of {total} rows": "Показани са {start}–{end} от {total} реда", "Rows per page": "Редове на страница", "Previous page": "Предишна страница", "Next page": "Следваща страница", "Table structure sections": "Раздели на структурата на таблицата", "Table": "Таблица", "Action": "Действие", "Database": "База данни", "Search actions and tables…": "Действия за търсене и таблици...", "Database:": "База данни:", "Select database": "Изберете база данни", "Browse {name}": "Преглед на {name}", "Browse table {name}": "Преглед на таблицата {name}", "Edit table {name}": "Редактиране на таблица {name}", "New Row": "Нов ред", "Insert a new row": "Вмъкване на нов ред", "Indexes": "Индекси", "Foreign keys": "Външни ключове", "Checks": "Проверки", "Triggers": "Тригери", "No secondary indexes defined.": "Няма дефинирани вторични индекси.", "No foreign keys defined.": "Няма дефинирани външни ключове.", "No checks defined.": "Няма дефинирани проверки.", "No triggers defined.": "Няма дефинирани тригери.", "Manage indexes": "Управление на индекси", "Add foreign key": "Добавете външен ключ", "Add check": "Добавете чек", "Add trigger": "Добавете тригер", "Columns": "Колони", "Sort": "Сортиране", "No entries.": "Няма записи.", "Row count": "Брой редове", "rows": "редове", "row": "ред", "{count} rows": "{count} реда", "{count} row": "{count} ред", "Tables per page": "Таблици на страница", "Databases per page": "Бази данни на страница", "tables": "маси", "databases": "бази данни", "Showing {start}–{end} of {total} {unit}": "Показани са {start}–{end} от {total} {unit}", "Page {number}": "Страница {number}", "View": "Преглед", "No tables or views in this database.": "Няма таблици или изгледи в тази база данни.", "Select {name}": "Изберете {name}", "Select all tables": "Изберете всички таблици", "Table name": "Име на таблица", "Database schema for {name}": "Схема на базата данни за {name}", "Schema": "Схема", "Open {name}": "Отворете {name}", "No databases available.": "Няма налични бази данни.", "Search operator": "Оператор за търсене", "Search across table data…": "Търсене в данни от таблици...", "Search table data": "Търсене на данни в таблица", "Search": "Търсене", "Search…": "Търсене...", "Search table": "Таблица за търсене", "All columns": "Всички колони", "Column": "Колона", "Operator": "Оператор", "Advanced": "Разширено", "Advanced table filters": "Разширени филтри за таблици", "Export selected rows": "Експортирайте избраните редове", "Selected rows": "Избрани редове", "Save changes": "Запазете промените", "Click to edit value (Shift+click opens full edit form)": "Щракнете, за да редактирате стойност (Shift+щракване отваря пълен формуляр за редактиране)", "Save": "Запазване", "Cancel": "Отказ", "Cancel editing this cell": "Отказ от редактирането на тази клетка", "No rows in this table.": "Няма редове в тази таблица.", "Value": "Стойност", "InnoDB (MySQL default)": "InnoDB (MySQL по подразбиране)", "InnoDB is selected by default (MySQL-compatible storage engine). A_I selects the auto-increment column. Add at least one column before saving.": "InnoDB е избран по подразбиране (съвместим с MySQL двигател за съхранение). A_I избира колоната за автоматично нарастване. Добавете поне една колона, преди да запазите.", "Add at least one column name before saving the table.": "Добавете поне едно име на колона, преди да запазите таблицата.", "Enter SQL command…": "Въведете SQL команда...", "SQL command": "SQL команда", "Expand full query": "Разгънете пълната заявка", "Collapse query": "Свиване на заявката", "Tables": "Маси", "New view": "New view", "New procedure": "New procedure", "New function": "New function", "New event": "New event", "Edit": "Редактиране", "Clone": "Клонинг", "Delete": "Delete", "Toggle sidebar": "Превключване на страничната лента", "Adminer theme": "Администраторска тема", "Adminer is free and developed by {author}. A donation helps support its development. {donate}": "Администраторът е безплатен и е разработен от {author}. Дарение подпомага развитието му. {donate}" };
  const el = { "Select": "Επιλέξτε", "Account": "Λογαριασμός", "System": "Σύστημα", "Light": "Φως", "Dark": "Σκοτεινό", "Language": "Γλώσσα", "Theme": "Θέμα", "Donate": "Δωρεά", "Log out": "Αποσυνδεθείτε", "Query": "Ερώτημα", "New ...": "Νέα...", "New table": "Νέο τραπέζι", "New query": "Νέο ερώτημα", "Import": "Εισαγωγή", "Export": "Εξαγωγή", "No tables in this database.": "Δεν υπάρχουν πίνακες σε αυτήν τη βάση δεδομένων.", "No matching tables.": "Δεν υπάρχουν πίνακες που να ταιριάζουν.", "Search databases": "Αναζήτηση βάσεων δεδομένων", "Search tables": "Αναζήτηση πινάκων", "Database navigation": "Πλοήγηση στη βάση δεδομένων", "More actions": "Περισσότερες ενέργειες", "Actions": "Δράσεις", "Create database": "Δημιουργία βάσης δεδομένων", "Open database {name}": "Άνοιγμα βάσης δεδομένων {name}", "No matching databases.": "Δεν υπάρχουν αντίστοιχες βάσεις δεδομένων.", "Databases ({count})": "Βάσεις δεδομένων ({count})", "Tables ({count})": "Πίνακες ({count})", "Logins": "Συνδέσεις", "Loading rows…": "Φόρτωση σειρών…", "No rows": "Χωρίς σειρές", "Showing {start}–{end} of {total} rows": "Εμφάνιση {start}–{end} από {total} σειρές", "Rows per page": "Σειρές ανά σελίδα", "Previous page": "Προηγούμενη σελίδα", "Next page": "Επόμενη σελίδα", "Table structure sections": "Τμήματα δομής πίνακα", "Table": "Πίνακας", "Action": "Δράση", "Database": "Βάση δεδομένων", "Search actions and tables…": "Αναζήτηση ενεργειών και πινάκων…", "Database:": "Βάση δεδομένων:", "Select database": "Επιλέξτε βάση δεδομένων", "Browse {name}": "Περιήγηση {name}", "Browse table {name}": "Περιήγηση στον πίνακα {name}", "Edit table {name}": "Επεξεργασία πίνακα {name}", "New Row": "Νέα σειρά", "Insert a new row": "Εισαγάγετε μια νέα σειρά", "Indexes": "Ευρετήρια", "Foreign keys": "Ξένα κλειδιά", "Checks": "Έλεγχοι", "Triggers": "Ενεργοποιητές", "No secondary indexes defined.": "Δεν έχουν καθοριστεί δευτερεύοντες δείκτες.", "No foreign keys defined.": "Δεν έχουν καθοριστεί ξένα κλειδιά.", "No checks defined.": "Δεν έχουν καθοριστεί έλεγχοι.", "No triggers defined.": "Δεν έχουν οριστεί ενεργοποιητές.", "Manage indexes": "Διαχείριση ευρετηρίων", "Add foreign key": "Προσθήκη ξένου κλειδιού", "Add check": "Προσθήκη επιταγής", "Add trigger": "Προσθήκη σκανδάλης", "Columns": "Στήλες", "Sort": "Ταξινόμηση", "No entries.": "Δεν υπάρχουν καταχωρήσεις.", "Row count": "Αριθμός σειρών", "rows": "σειρές", "row": "σειρά", "{count} rows": "{count} σειρές", "{count} row": "{count} σειρά", "Tables per page": "Πίνακες ανά σελίδα", "Databases per page": "Βάσεις δεδομένων ανά σελίδα", "tables": "τραπέζια", "databases": "βάσεις δεδομένων", "Showing {start}–{end} of {total} {unit}": "Εμφάνιση {start}–{end} από {total} {unit}", "Page {number}": "Σελίδα {number}", "View": "Προβολή", "No tables or views in this database.": "Δεν υπάρχουν πίνακες ή προβολές σε αυτήν τη βάση δεδομένων.", "Select {name}": "Επιλέξτε {name}", "Select all tables": "Επιλέξτε όλους τους πίνακες", "Table name": "Όνομα πίνακα", "Database schema for {name}": "Σχήμα βάσης δεδομένων για {name}", "Schema": "Σχήμα", "Open {name}": "Άνοιγμα {name}", "No databases available.": "Δεν υπάρχουν διαθέσιμες βάσεις δεδομένων.", "Search operator": "Αναζήτηση χειριστή", "Search across table data…": "Αναζήτηση σε δεδομένα πίνακα…", "Search table data": "Αναζήτηση δεδομένων πίνακα", "Search": "Αναζήτηση", "Search…": "Αναζήτηση…", "Search table": "Πίνακας αναζήτησης", "All columns": "Όλες οι στήλες", "Column": "Στήλη", "Operator": "Χειριστής", "Advanced": "Προχωρημένο", "Advanced table filters": "Προηγμένα φίλτρα πίνακα", "Export selected rows": "Εξαγωγή επιλεγμένων σειρών", "Selected rows": "Επιλεγμένες σειρές", "Save changes": "Αποθήκευση αλλαγών", "Click to edit value (Shift+click opens full edit form)": "Κάντε κλικ για να επεξεργαστείτε την τιμή (Shift+click ανοίγει την πλήρη φόρμα επεξεργασίας)", "Save": "Αποθήκευση", "Cancel": "Ακύρωση", "Cancel editing this cell": "Ακυρώστε την επεξεργασία αυτού του κελιού", "No rows in this table.": "Δεν υπάρχουν σειρές σε αυτόν τον πίνακα.", "Value": "Αξία", "InnoDB (MySQL default)": "InnoDB (προεπιλογή MySQL)", "InnoDB is selected by default (MySQL-compatible storage engine). A_I selects the auto-increment column. Add at least one column before saving.": "Το InnoDB επιλέγεται από προεπιλογή (μηχανή αποθήκευσης συμβατή με MySQL). Το A_I επιλέγει τη στήλη αυτόματης αύξησης. Προσθέστε τουλάχιστον μία στήλη πριν την αποθήκευση.", "Add at least one column name before saving the table.": "Προσθέστε τουλάχιστον ένα όνομα στήλης πριν αποθηκεύσετε τον πίνακα.", "Enter SQL command…": "Εισαγάγετε την εντολή SQL…", "SQL command": "Εντολή SQL", "Expand full query": "Αναπτύξτε το πλήρες ερώτημα", "Collapse query": "Σύμπτυξη ερωτήματος", "Tables": "Πίνακες", "New view": "Νέα προβολή", "New procedure": "Νέα διαδικασία", "New function": "Νέα λειτουργία", "New event": "Νέα εκδήλωση", "Edit": "Επεξεργασία", "Clone": "Κλώνος", "Delete": "Διαγραφή", "Toggle sidebar": "Εναλλαγή πλευρικής γραμμής", "Adminer theme": "Θέμα διαχειριστή", "Adminer is free and developed by {author}. A donation helps support its development. {donate}": "Το Adminer είναι δωρεάν και αναπτύχθηκε από την {author}. Μια δωρεά βοηθά στην υποστήριξη της ανάπτυξής του. {donate}" };
  const ru = { "Select": "Выбрать", "Account": "Аккаунт", "System": "Система", "Light": "Свет", "Dark": "Темный", "Language": "Язык", "Theme": "Тема", "Donate": "Пожертвовать", "Log out": "Выйти", "Query": "Запрос", "New ...": "Новый...", "New table": "Новый стол", "New query": "Новый запрос", "Import": "Импорт", "Export": "Экспорт", "No tables in this database.": "В этой базе данных нет таблиц.", "No matching tables.": "Нет соответствующих таблиц.", "Search databases": "Поиск по базам данных", "Search tables": "Поиск таблиц", "Database navigation": "Навигация по базе данных", "More actions": "Дополнительные действия", "Actions": "Действия", "Create database": "Создать базу данных", "Open database {name}": "Открыть базу данных {name}", "No matching databases.": "Нет соответствующих баз данных.", "Databases ({count})": "Базы данных ({count})", "Tables ({count})": "Таблицы ({count})", "Logins": "Логины", "Loading rows…": "Загрузка строк…", "No rows": "Нет строк", "Showing {start}–{end} of {total} rows": "Показаны {start}–{end} из {total} строк", "Rows per page": "Строков на странице", "Previous page": "Предыдущая страница", "Next page": "Следующая страница", "Table structure sections": "Разделы структуры таблицы", "Table": "Таблица", "Action": "Действие", "Database": "База данных", "Search actions and tables…": "Поиск действий и таблиц…", "Database:": "База данных:", "Select database": "Выберите базу данных", "Browse {name}": "Просмотр {name}", "Browse table {name}": "Просмотр таблицы {name}", "Edit table {name}": "Редактировать таблицу {name}", "New Row": "Новый ряд", "Insert a new row": "Вставить новую строку", "Indexes": "Индексы", "Foreign keys": "Внешние ключи", "Checks": "Чеки", "Triggers": "Триггеры", "No secondary indexes defined.": "Вторичные индексы не определены.", "No foreign keys defined.": "Внешние ключи не определены.", "No checks defined.": "Проверки не определены.", "No triggers defined.": "Триггеры не определены.", "Manage indexes": "Управление индексами", "Add foreign key": "Добавить внешний ключ", "Add check": "Добавить чек", "Add trigger": "Добавить триггер", "Columns": "Столбцы", "Sort": "Сортировать", "No entries.": "Нет записей.", "Row count": "Количество строк", "rows": "ряды", "row": "строка", "{count} rows": "{count} строк", "{count} row": "{count} строка", "Tables per page": "Таблиц на странице", "Databases per page": "Базы данных на странице", "tables": "столы", "databases": "базы данных", "Showing {start}–{end} of {total} {unit}": "Показаны {start}–{end} из {total} {unit}", "Page {number}": "Страница {number}", "View": "Посмотреть", "No tables or views in this database.": "В этой базе данных нет таблиц и представлений.", "Select {name}": "Выберите {name}", "Select all tables": "Выбрать все таблицы", "Table name": "Имя таблицы", "Database schema for {name}": "Схема базы данных для {name}", "Schema": "Схема", "Open {name}": "Открыть {name}", "No databases available.": "Нет доступных баз данных.", "Search operator": "Поисковый оператор", "Search across table data…": "Поиск по данным таблицы…", "Search table data": "Поиск данных таблицы", "Search": "Поиск", "Search…": "Искать…", "Search table": "Таблица поиска", "All columns": "Все столбцы", "Column": "Столбец", "Operator": "Оператор", "Advanced": "Расширенный", "Advanced table filters": "Расширенные фильтры таблиц", "Export selected rows": "Экспортировать выбранные строки", "Selected rows": "Выбранные строки", "Save changes": "Сохранить изменения", "Click to edit value (Shift+click opens full edit form)": "Нажмите, чтобы изменить значение (Shift+щелчок открывает полную форму редактирования)", "Save": "Сохранить", "Cancel": "Отмена", "Cancel editing this cell": "Отменить редактирование этой ячейки", "No rows in this table.": "В этой таблице нет строк.", "Value": "Значение", "InnoDB (MySQL default)": "InnoDB (по умолчанию MySQL)", "InnoDB is selected by default (MySQL-compatible storage engine). A_I selects the auto-increment column. Add at least one column before saving.": "По умолчанию выбран InnoDB (MySQL-совместимый механизм хранения). A_I выбирает столбец с автоинкрементом. Перед сохранением добавьте хотя бы один столбец.", "Add at least one column name before saving the table.": "Прежде чем сохранять таблицу, добавьте хотя бы одно имя столбца.", "Enter SQL command…": "Введите команду SQL…", "SQL command": "SQL-команда", "Expand full query": "Развернуть полный запрос", "Collapse query": "Свернуть запрос", "Tables": "Таблицы", "New view": "Новый вид", "New procedure": "Новая процедура", "New function": "Новая функция", "New event": "Новое событие", "Edit": "Редактировать", "Clone": "Клонировать", "Delete": "Удалить", "Toggle sidebar": "Переключить боковую панель", "Adminer theme": "Тема администратора", "Adminer is free and developed by {author}. A donation helps support its development. {donate}": "Adminer бесплатен и разработан {author}. Пожертвование помогает поддержать его развитие. {donate}" };
  const sr = { "Select": "Изаберите", "Account": "Рачун", "System": "Систем", "Light": "Светлост", "Dark": "Дарк", "Language": "Језик", "Theme": "Тема", "Donate": "Донирајте", "Log out": "Одјавите се", "Query": "Упит", "New ...": "Ново ...", "New table": "Нови сто", "New query": "Нови упит", "Import": "Увоз", "Export": "Извоз", "No tables in this database.": "Нема табела у овој бази података.", "No matching tables.": "Нема одговарајућих табела.", "Search databases": "Претражи базе података", "Search tables": "Претражи табеле", "Database navigation": "Навигација у бази података", "More actions": "Више акција", "Actions": "Акције", "Create database": "Креирајте базу података", "Open database {name}": "Отвори базу података {name}", "No matching databases.": "Нема одговарајућих база података.", "Databases ({count})": "Базе података ({count})", "Tables ({count})": "Табеле ({count})", "Logins": "Логинс", "Loading rows…": "Учитавање редова…", "No rows": "Нема редова", "Showing {start}–{end} of {total} rows": "Приказује {start}–{end} од {total} редова", "Rows per page": "Редова по страници", "Previous page": "Претходна страница", "Next page": "Следећа страница", "Table structure sections": "Секције структуре табеле", "Table": "Табле", "Action": "Акција", "Database": "База података", "Search actions and tables…": "Акције претраге и табеле…", "Database:": "База података:", "Select database": "Изаберите базу података", "Browse {name}": "Прегледај {name}", "Browse table {name}": "Прегледај табелу {name}", "Edit table {name}": "Уреди табелу {name}", "New Row": "Нови ред", "Insert a new row": "Уметните нови ред", "Indexes": "Индекси", "Foreign keys": "Страни кључеви", "Checks": "Чекови", "Triggers": "Триггерс", "No secondary indexes defined.": "Нема дефинисаних секундарних индекса.", "No foreign keys defined.": "Нема дефинисаних страних кључева.", "No checks defined.": "Нема дефинисаних провера.", "No triggers defined.": "Нема дефинисаних покретача.", "Manage indexes": "Управљајте индексима", "Add foreign key": "Додајте страни кључ", "Add check": "Додајте чек", "Add trigger": "Додај окидач", "Columns": "Колумне", "Sort": "Сортирај", "No entries.": "Нема уноса.", "Row count": "Број редова", "rows": "редова", "row": "ред", "{count} rows": "{count} редова", "{count} row": "{count} ред", "Tables per page": "Табеле по страници", "Databases per page": "Базе података по страници", "tables": "табеле", "databases": "базе података", "Showing {start}–{end} of {total} {unit}": "Приказ {start}–{end} од {total} {unit}", "Page {number}": "Страница {number}", "View": "Виев", "No tables or views in this database.": "Нема табела или приказа у овој бази података.", "Select {name}": "Изаберите {name}", "Select all tables": "Изаберите све табеле", "Table name": "Назив табеле", "Database schema for {name}": "Шема базе података за {name}", "Schema": "Шема", "Open {name}": "Отвори {name}", "No databases available.": "Нема доступних база података.", "Search operator": "Оператор претраге", "Search across table data…": "Претражујте податке табеле…", "Search table data": "Претражите податке табеле", "Search": "Тражи", "Search…": "Тражи…", "Search table": "Табела за претрагу", "All columns": "Све колоне", "Column": "Колона", "Operator": "Оператер", "Advanced": "Напредно", "Advanced table filters": "Напредни филтери табеле", "Export selected rows": "Извези изабране редове", "Selected rows": "Изабрани редови", "Save changes": "Сачувај промене", "Click to edit value (Shift+click opens full edit form)": "Кликните да бисте изменили вредност (Схифт+клик отвара цео образац за уређивање)", "Save": "Сачувај", "Cancel": "Откажи", "Cancel editing this cell": "Откажите уређивање ове ћелије", "No rows in this table.": "Нема редова у овој табели.", "Value": "Валуе", "InnoDB (MySQL default)": "ИнноДБ (подразумевана МиСКЛ)", "InnoDB is selected by default (MySQL-compatible storage engine). A_I selects the auto-increment column. Add at least one column before saving.": "ИнноДБ је подразумевано изабран (машина за складиштење компатибилна са МиСКЛ). А_И бира колону за аутоматско повећање. Додајте најмање једну колону пре чувања.", "Add at least one column name before saving the table.": "Додајте најмање једно име колоне пре него што сачувате табелу.", "Enter SQL command…": "Унесите СКЛ команду…", "SQL command": "СКЛ команда", "Expand full query": "Проширите цео упит", "Collapse query": "Скупи упит", "Tables": "Табле", "New view": "Нови поглед", "New procedure": "Нова процедура", "New function": "Нова функција", "New event": "Нови догађај", "Edit": "Уреди", "Clone": "Клон", "Delete": "Избриши", "Toggle sidebar": "Пребаци бочну траку", "Adminer theme": "Администраторска тема", "Adminer is free and developed by {author}. A donation helps support its development. {donate}": "Админер је бесплатан и развијен од стране {author}. Донација помаже њеном развоју. {donate}" };
  const uk = { "Select": "Виберіть", "Account": "Обліковий запис", "System": "система", "Light": "світло", "Dark": "Темний", "Language": "Мова", "Theme": "Тема", "Donate": "Пожертвуйте", "Log out": "Вийти", "Query": "Запит", "New ...": "Новий...", "New table": "Новий стіл", "New query": "Новий запит", "Import": "Імпорт", "Export": "Експорт", "No tables in this database.": "У цій базі даних немає таблиць.", "No matching tables.": "Немає відповідних таблиць.", "Search databases": "Пошук по базах даних", "Search tables": "Пошук таблиць", "Database navigation": "Навігація по базі даних", "More actions": "Більше дій", "Actions": "Дії", "Create database": "Створити базу даних", "Open database {name}": "Відкрита база даних {name}", "No matching databases.": "Немає відповідних баз даних.", "Databases ({count})": "Бази даних ({count})", "Tables ({count})": "Таблиці ({count})", "Logins": "Логіни", "Loading rows…": "Завантаження рядків…", "No rows": "Без рядків", "Showing {start}–{end} of {total} rows": "Показано {start}–{end} з {total} рядків", "Rows per page": "Рядків на сторінці", "Previous page": "Попередня сторінка", "Next page": "Наступна сторінка", "Table structure sections": "Розділи структури таблиці", "Table": "Таблиця", "Action": "Дія", "Database": "База даних", "Search actions and tables…": "Пошукові дії та таблиці…", "Database:": "База даних:", "Select database": "Виберіть базу даних", "Browse {name}": "Огляд {name}", "Browse table {name}": "Переглянути таблицю {name}", "Edit table {name}": "Редагувати таблицю {name}", "New Row": "Новий рядок", "Insert a new row": "Вставте новий рядок", "Indexes": "Індекси", "Foreign keys": "Зовнішні ключі", "Checks": "Чеки", "Triggers": "Тригери", "No secondary indexes defined.": "Вторинних індексів не визначено.", "No foreign keys defined.": "Зовнішні ключі не визначені.", "No checks defined.": "Перевірки не визначено.", "No triggers defined.": "Тригери не визначені.", "Manage indexes": "Керуйте індексами", "Add foreign key": "Додайте зовнішній ключ", "Add check": "Додати чек", "Add trigger": "Додати тригер", "Columns": "Стовпці", "Sort": "Сортувати", "No entries.": "Записів немає.", "Row count": "Підрахунок рядків", "rows": "рядки", "row": "рядок", "{count} rows": "{count} рядків", "{count} row": "{count} рядок", "Tables per page": "Таблиці на сторінку", "Databases per page": "Бази даних на сторінку", "tables": "таблиці", "databases": "бази даних", "Showing {start}–{end} of {total} {unit}": "Показано {start}–{end} з {total} {unit}", "Page {number}": "Сторінка {number}", "View": "Переглянути", "No tables or views in this database.": "У цій базі даних немає таблиць або представлень.", "Select {name}": "Виберіть {name}", "Select all tables": "Виберіть усі таблиці", "Table name": "Назва таблиці", "Database schema for {name}": "Схема бази даних для {name}", "Schema": "Схема", "Open {name}": "Відкрити {name}", "No databases available.": "Бази даних відсутні.", "Search operator": "Оператор пошуку", "Search across table data…": "Пошук у даних таблиці…", "Search table data": "Пошук даних таблиці", "Search": "Пошук", "Search…": "Пошук…", "Search table": "Таблиця пошуку", "All columns": "Всі колонки", "Column": "Колонка", "Operator": "Оператор", "Advanced": "Просунутий", "Advanced table filters": "Розширені фільтри таблиць", "Export selected rows": "Експортувати вибрані рядки", "Selected rows": "Вибрані рядки", "Save changes": "Зберегти зміни", "Click to edit value (Shift+click opens full edit form)": "Клацніть, щоб редагувати значення (Shift+клацання відкриває повну форму редагування)", "Save": "зберегти", "Cancel": "Скасувати", "Cancel editing this cell": "Скасувати редагування цієї клітинки", "No rows in this table.": "У цій таблиці немає рядків.", "Value": "Значення", "InnoDB (MySQL default)": "InnoDB (за умовчанням MySQL)", "InnoDB is selected by default (MySQL-compatible storage engine). A_I selects the auto-increment column. Add at least one column before saving.": "InnoDB вибрано за замовчуванням (сумісна з MySQL система зберігання). A_I вибирає стовпець автоматичного збільшення. Додайте принаймні один стовпець перед збереженням.", "Add at least one column name before saving the table.": "Додайте принаймні одну назву стовпця перед збереженням таблиці.", "Enter SQL command…": "Введіть команду SQL…", "SQL command": "Команда SQL", "Expand full query": "Розгорнути повний запит", "Collapse query": "Згорнути запит", "Tables": "Таблиці", "New view": "Новий вигляд", "New procedure": "Нова процедура", "New function": "Нова функція", "New event": "Нова подія", "Edit": "Редагувати", "Clone": "Клон", "Delete": "Видалити", "Toggle sidebar": "Перемкнути бічну панель", "Adminer theme": "Тема адміністратора", "Adminer is free and developed by {author}. A donation helps support its development. {donate}": "Адміністратор безкоштовний і розроблений {author}. Пожертвування допомагає підтримувати його розвиток. {donate}" };
  const he = { "Select": "בחר", "Account": "חשבון", "System": "מערכת", "Light": "אור", "Dark": "כהה", "Language": "שפה", "Theme": "נושא", "Donate": "לתרום", "Log out": "התנתק", "Query": "שאילתה", "New ...": "חדש...", "New table": "שולחן חדש", "New query": "שאילתה חדשה", "Import": "ייבוא", "Export": "ייצוא", "No tables in this database.": "אין טבלאות במסד הנתונים הזה.", "No matching tables.": "אין טבלאות תואמות.", "Search databases": "חיפוש במאגרי מידע", "Search tables": "חפש בטבלאות", "Database navigation": "ניווט במסד נתונים", "More actions": "עוד פעולות", "Actions": "פעולות", "Create database": "צור מסד נתונים", "Open database {name}": "פתח מסד נתונים {name}", "No matching databases.": "אין מסדי נתונים תואמים.", "Databases ({count})": "מסדי נתונים ({count})", "Tables ({count})": "טבלאות ({count})", "Logins": "כניסות", "Loading rows…": "טוען שורות...", "No rows": "אין שורות", "Showing {start}–{end} of {total} rows": "מציג {start}–{end} מתוך {total} שורות", "Rows per page": "שורות בעמוד", "Previous page": "העמוד הקודם", "Next page": "העמוד הבא", "Table structure sections": "קטעי מבנה השולחן", "Table": "שולחן", "Action": "פעולה", "Database": "מסד נתונים", "Search actions and tables…": "חיפוש פעולות וטבלאות...", "Database:": "מסד נתונים:", "Select database": "בחר מסד נתונים", "Browse {name}": "עיין ב-{name}", "Browse table {name}": "עיון בטבלה {name}", "Edit table {name}": "ערוך טבלה {name}", "New Row": "שורה חדשה", "Insert a new row": "הכנס שורה חדשה", "Indexes": "אינדקסים", "Foreign keys": "מפתחות זרים", "Checks": "צ'קים", "Triggers": "טריגרים", "No secondary indexes defined.": "לא הוגדרו אינדקסים משניים.", "No foreign keys defined.": "לא הוגדרו מפתחות זרים.", "No checks defined.": "לא הוגדרו צ'קים.", "No triggers defined.": "לא הוגדרו טריגרים.", "Manage indexes": "נהל אינדקסים", "Add foreign key": "הוסף מפתח זר", "Add check": "הוסף צ'ק", "Add trigger": "הוסף טריגר", "Columns": "עמודות", "Sort": "מיון", "No entries.": "אין ערכים.", "Row count": "ספירת שורות", "rows": "שורות", "row": "שורה", "{count} rows": "{count} שורות", "{count} row": "{count} שורה", "Tables per page": "טבלאות לכל עמוד", "Databases per page": "מאגרי מידע לכל עמוד", "tables": "שולחנות", "databases": "מסדי נתונים", "Showing {start}–{end} of {total} {unit}": "מציג {start}–{end} מתוך {total} {unit}", "Page {number}": "עמוד {number}", "View": "הצג", "No tables or views in this database.": "אין טבלאות או תצוגות במסד נתונים זה.", "Select {name}": "בחר {name}", "Select all tables": "בחר את כל הטבלאות", "Table name": "שם הטבלה", "Database schema for {name}": "סכימת מסד נתונים עבור {name}", "Schema": "סכימה", "Open {name}": "פתח את {name}", "No databases available.": "אין מסדי נתונים זמינים.", "Search operator": "מפעיל חיפוש", "Search across table data…": "חפש בנתוני טבלה...", "Search table data": "חיפוש נתוני טבלה", "Search": "חפש", "Search…": "חפש...", "Search table": "חפש בטבלה", "All columns": "כל העמודות", "Column": "עמודה", "Operator": "מפעיל", "Advanced": "מתקדם", "Advanced table filters": "מסנני טבלה מתקדמים", "Export selected rows": "ייצא שורות נבחרות", "Selected rows": "שורות נבחרות", "Save changes": "שמור שינויים", "Click to edit value (Shift+click opens full edit form)": "לחץ כדי לערוך ערך (Shift+לחץ פותח טופס עריכה מלא)", "Save": "שמור", "Cancel": "בטל", "Cancel editing this cell": "בטל את עריכת התא הזה", "No rows in this table.": "אין שורות בטבלה זו.", "Value": "ערך", "InnoDB (MySQL default)": "InnoDB (ברירת מחדל של MySQL)", "InnoDB is selected by default (MySQL-compatible storage engine). A_I selects the auto-increment column. Add at least one column before saving.": "InnoDB נבחר כברירת מחדל (מנוע אחסון תואם MySQL). A_I בוחר בעמודת ההגדלה האוטומטית. הוסף לפחות עמודה אחת לפני השמירה.", "Add at least one column name before saving the table.": "הוסף שם עמודה אחד לפחות לפני שמירת הטבלה.", "Enter SQL command…": "הזן פקודת SQL...", "SQL command": "פקודת SQL", "Expand full query": "הרחב את השאילתה המלאה", "Collapse query": "כווץ שאילתה", "Tables": "טבלאות", "New view": "נוף חדש", "New procedure": "נוהל חדש", "New function": "פונקציה חדשה", "New event": "אירוע חדש", "Edit": "ערוך", "Clone": "שיבוט", "Delete": "מחק", "Toggle sidebar": "החלף את סרגל הצד", "Adminer theme": "נושא מנהל", "Adminer is free and developed by {author}. A donation helps support its development. {donate}": "Adminer הוא חינמי ופותח על ידי {author}. תרומה מסייעת בפיתוחו. {donate}" };
  const ar = { "Select": "اختر", "Account": "الحساب", "System": "النظام", "Light": "ضوء", "Dark": "الظلام", "Language": "اللغة", "Theme": "الموضوع", "Donate": "تبرع", "Log out": "تسجيل الخروج", "Query": "الاستعلام", "New ...": "جديد ...", "New table": "طاولة جديدة", "New query": "استعلام جديد", "Import": "استيراد", "Export": "تصدير", "No tables in this database.": "لا توجد جداول في قاعدة البيانات هذه.", "No matching tables.": "لا توجد جداول مطابقة.", "Search databases": "البحث في قواعد البيانات", "Search tables": "جداول البحث", "Database navigation": "التنقل في قاعدة البيانات", "More actions": "المزيد من الإجراءات", "Actions": "الإجراءات", "Create database": "إنشاء قاعدة بيانات", "Open database {name}": "فتح قاعدة البيانات {name}", "No matching databases.": "لا توجد قواعد بيانات مطابقة.", "Databases ({count})": "قواعد البيانات ({count})", "Tables ({count})": "الجداول ({count})", "Logins": "تسجيلات الدخول", "Loading rows…": "جارٍ تحميل الصفوف...", "No rows": "لا توجد صفوف", "Showing {start}–{end} of {total} rows": "عرض {start}–{end} من {total} صف", "Rows per page": "صفوف لكل صفحة", "Previous page": "الصفحة السابقة", "Next page": "الصفحة التالية", "Table structure sections": "أقسام هيكل الجدول", "Table": "الجدول", "Action": "العمل", "Database": "قاعدة البيانات", "Search actions and tables…": "إجراءات البحث والجداول...", "Database:": "قاعدة البيانات:", "Select database": "حدد قاعدة البيانات", "Browse {name}": "تصفح {name}", "Browse table {name}": "تصفح الجدول {name}", "Edit table {name}": "تحرير الجدول {name}", "New Row": "صف جديد", "Insert a new row": "أدخل صفًا جديدًا", "Indexes": "الفهارس", "Foreign keys": "مفاتيح خارجية", "Checks": "الشيكات", "Triggers": "المشغلات", "No secondary indexes defined.": "لم يتم تحديد فهارس ثانوية.", "No foreign keys defined.": "لم يتم تحديد مفاتيح خارجية.", "No checks defined.": "لم يتم تحديد الشيكات.", "No triggers defined.": "لم يتم تحديد أي مشغلات.", "Manage indexes": "إدارة الفهارس", "Add foreign key": "إضافة مفتاح خارجي", "Add check": "أضف الشيك", "Add trigger": "إضافة الزناد", "Columns": "أعمدة", "Sort": "فرز", "No entries.": "لا توجد إدخالات.", "Row count": "عدد الصفوف", "rows": "صفوف", "row": "صف", "{count} rows": "{count} صفوف", "{count} row": "{count} صف", "Tables per page": "الجداول لكل صفحة", "Databases per page": "قواعد البيانات لكل صفحة", "tables": "الجداول", "databases": "قواعد البيانات", "Showing {start}–{end} of {total} {unit}": "عرض {start}–{end} من {total} {unit}", "Page {number}": "الصفحة {number}", "View": "عرض", "No tables or views in this database.": "لا توجد جداول أو طرق عرض في قاعدة البيانات هذه.", "Select {name}": "حدد {name}", "Select all tables": "حدد كافة الجداول", "Table name": "اسم الجدول", "Database schema for {name}": "مخطط قاعدة البيانات لـ {name}", "Schema": "المخطط", "Open {name}": "فتح {name}", "No databases available.": "لا توجد قواعد بيانات متاحة.", "Search operator": "مشغل البحث", "Search across table data…": "البحث عبر بيانات الجدول...", "Search table data": "بحث في بيانات الجدول", "Search": "بحث", "Search…": "بحث…", "Search table": "جدول البحث", "All columns": "جميع الأعمدة", "Column": "العمود", "Operator": "المشغل", "Advanced": "متقدم", "Advanced table filters": "مرشحات الجدول المتقدمة", "Export selected rows": "تصدير الصفوف المحددة", "Selected rows": "صفوف مختارة", "Save changes": "حفظ التغييرات", "Click to edit value (Shift+click opens full edit form)": "انقر لتحرير القيمة (يفتح Shift+نقر نموذج التحرير الكامل)", "Save": "حفظ", "Cancel": "إلغاء", "Cancel editing this cell": "إلغاء تحرير هذه الخلية", "No rows in this table.": "لا توجد صفوف في هذا الجدول.", "Value": "القيمة", "InnoDB (MySQL default)": "InnoDB (MySQL الافتراضي)", "InnoDB is selected by default (MySQL-compatible storage engine). A_I selects the auto-increment column. Add at least one column before saving.": "يتم تحديد InnoDB افتراضيًا (محرك تخزين متوافق مع MySQL). A_I يحدد عمود الزيادة التلقائية. أضف عمودًا واحدًا على الأقل قبل الحفظ.", "Add at least one column name before saving the table.": "أضف اسم عمود واحد على الأقل قبل حفظ الجدول.", "Enter SQL command…": "أدخل أمر SQL...", "SQL command": "أمر SQL", "Expand full query": "قم بتوسيع الاستعلام الكامل", "Collapse query": "طي الاستعلام", "Tables": "الجداول", "New view": "عرض جديد", "New procedure": "إجراء جديد", "New function": "وظيفة جديدة", "New event": "حدث جديد", "Edit": "تحرير", "Clone": "استنساخ", "Delete": "حذف", "Toggle sidebar": "تبديل الشريط الجانبي", "Adminer theme": "موضوع المشرف", "Adminer is free and developed by {author}. A donation helps support its development. {donate}": "المشرف مجاني وتم تطويره بواسطة {author}. التبرع يساعد في دعم تطورها. {donate}" };
  const fa = { "Select": "انتخاب کنید", "Account": "حساب", "System": "سیستم", "Light": "نور", "Dark": "تاریک", "Language": "زبان", "Theme": "موضوع", "Donate": "اهدا کنید", "Log out": "از سیستم خارج شوید", "Query": "پرس و جو", "New ...": "جدید...", "New table": "میز جدید", "New query": "پرس و جو جدید", "Import": "واردات", "Export": "صادرات", "No tables in this database.": "هیچ جدولی در این پایگاه داده وجود ندارد.", "No matching tables.": "هیچ جدول منطبقی وجود ندارد.", "Search databases": "جستجو در پایگاه های داده", "Search tables": "جستجو در جداول", "Database navigation": "ناوبری پایگاه داده", "More actions": "اقدامات بیشتر", "Actions": "اقدامات", "Create database": "ایجاد پایگاه داده", "Open database {name}": "باز کردن پایگاه داده {name}", "No matching databases.": "هیچ پایگاه داده منطبقی وجود ندارد.", "Databases ({count})": "پایگاه های داده ({count})", "Tables ({count})": "جداول ({count})", "Logins": "ورود به سیستم", "Loading rows…": "در حال بارگیری ردیف‌ها…", "No rows": "بدون ردیف", "Showing {start}–{end} of {total} rows": "نمایش {start}–{end} از {total} ردیف", "Rows per page": "ردیف در هر صفحه", "Previous page": "صفحه قبلی", "Next page": "صفحه بعدی", "Table structure sections": "بخش های ساختار جدول", "Table": "جدول", "Action": "اقدام", "Database": "پایگاه داده", "Search actions and tables…": "جستجوی اقدامات و جداول…", "Database:": "پایگاه داده:", "Select database": "پایگاه داده را انتخاب کنید", "Browse {name}": "مرور {name}", "Browse table {name}": "مرور جدول {name}", "Edit table {name}": "ویرایش جدول {name}", "New Row": "ردیف جدید", "Insert a new row": "یک ردیف جدید درج کنید", "Indexes": "شاخص ها", "Foreign keys": "کلیدهای خارجی", "Checks": "چک ها", "Triggers": "محرک ها", "No secondary indexes defined.": "هیچ شاخص ثانویه تعریف نشده است.", "No foreign keys defined.": "هیچ کلید خارجی تعریف نشده است.", "No checks defined.": "هیچ چکی تعریف نشده است.", "No triggers defined.": "هیچ محرکی تعریف نشده است.", "Manage indexes": "فهرست ها را مدیریت کنید", "Add foreign key": "اضافه کردن کلید خارجی", "Add check": "چک اضافه کنید", "Add trigger": "ماشه را اضافه کنید", "Columns": "ستون ها", "Sort": "مرتب کردن", "No entries.": "ورودی وجود ندارد.", "Row count": "تعداد ردیف", "rows": "ردیف ها", "row": "ردیف", "{count} rows": "{count} ردیف", "{count} row": "{count} ردیف", "Tables per page": "جداول در هر صفحه", "Databases per page": "پایگاه های داده در هر صفحه", "tables": "جداول", "databases": "پایگاه های داده", "Showing {start}–{end} of {total} {unit}": "نمایش {start}–{end} از {total} {unit}", "Page {number}": "صفحه {number}", "View": "مشاهده کنید", "No tables or views in this database.": "هیچ جدول یا نمایشی در این پایگاه داده وجود ندارد.", "Select {name}": "{name} را انتخاب کنید", "Select all tables": "همه جداول را انتخاب کنید", "Table name": "نام جدول", "Database schema for {name}": "طرح واره پایگاه داده برای {name}", "Schema": "طرحواره", "Open {name}": "باز کردن {name}", "No databases available.": "هیچ پایگاه داده ای در دسترس نیست.", "Search operator": "اپراتور جستجو", "Search across table data…": "جستجو در داده های جدول…", "Search table data": "جستجوی داده های جدول", "Search": "جستجو کنید", "Search…": "جستجو…", "Search table": "جدول جستجو", "All columns": "همه ستون ها", "Column": "ستون", "Operator": "اپراتور", "Advanced": "پیشرفته", "Advanced table filters": "فیلترهای جدول پیشرفته", "Export selected rows": "صادر کردن ردیف های انتخاب شده", "Selected rows": "ردیف های انتخاب شده", "Save changes": "ذخیره تغییرات", "Click to edit value (Shift+click opens full edit form)": "برای ویرایش مقدار کلیک کنید (Shift + کلیک فرم ویرایش کامل را باز می کند)", "Save": "ذخیره کنید", "Cancel": "لغو کنید", "Cancel editing this cell": "لغو ویرایش این سلول", "No rows in this table.": "هیچ ردیفی در این جدول وجود ندارد.", "Value": "ارزش", "InnoDB (MySQL default)": "InnoDB (پیش‌فرض MySQL)", "InnoDB is selected by default (MySQL-compatible storage engine). A_I selects the auto-increment column. Add at least one column before saving.": "InnoDB به طور پیش فرض انتخاب شده است (موتور ذخیره سازی سازگار با MySQL). A_I ستون افزایش خودکار را انتخاب می کند. قبل از ذخیره حداقل یک ستون اضافه کنید.", "Add at least one column name before saving the table.": "قبل از ذخیره کردن جدول حداقل یک نام ستون اضافه کنید.", "Enter SQL command…": "دستور SQL را وارد کنید…", "SQL command": "دستور SQL", "Expand full query": "جستجوی کامل را گسترش دهید", "Collapse query": "کوچک کردن پرس و جو", "Tables": "جداول", "New view": "نمای جدید", "New procedure": "رویه جدید", "New function": "عملکرد جدید", "New event": "رویداد جدید", "Edit": "ویرایش کنید", "Clone": "کلون", "Delete": "حذف کنید", "Toggle sidebar": "نوار کناری را تغییر دهید", "Adminer theme": "تم ادمین", "Adminer is free and developed by {author}. A donation helps support its development. {donate}": "Adminer رایگان است و توسط {author} توسعه یافته است. کمک مالی به توسعه آن کمک می کند. {donate}" };
  const hi = { "Select": "चयन करें", "Account": "खाता", "System": "सिस्टम", "Light": "रोशनी", "Dark": "अंधेरा", "Language": "भाषा", "Theme": "थीम", "Donate": "दान करें", "Log out": "लॉग आउट करें", "Query": "प्रश्न", "New ...": "नया...", "New table": "नई मेज", "New query": "नई क्वेरी", "Import": "आयात करें", "Export": "निर्यात करें", "No tables in this database.": "इस डेटाबेस में कोई तालिका नहीं.", "No matching tables.": "कोई मिलान तालिका नहीं.", "Search databases": "डेटाबेस खोजें", "Search tables": "तालिकाएँ खोजें", "Database navigation": "डेटाबेस नेविगेशन", "More actions": "अधिक क्रियाएं", "Actions": "क्रियाएँ", "Create database": "डेटाबेस बनाएं", "Open database {name}": "डेटाबेस खोलें {name}", "No matching databases.": "कोई मेल खाता डेटाबेस नहीं.", "Databases ({count})": "डेटाबेस ({count})", "Tables ({count})": "टेबल्स ({count})", "Logins": "लॉगिन", "Loading rows…": "पंक्तियाँ लोड हो रही हैं...", "No rows": "कोई पंक्तियाँ नहीं", "Showing {start}–{end} of {total} rows": "{start}-{end} की {total} पंक्तियाँ दिखाई जा रही हैं", "Rows per page": "प्रति पृष्ठ पंक्तियाँ", "Previous page": "पिछला पृष्ठ", "Next page": "अगला पेज", "Table structure sections": "तालिका संरचना अनुभाग", "Table": "टेबल", "Action": "कार्रवाई", "Database": "डेटाबेस", "Search actions and tables…": "खोज क्रियाएँ और तालिकाएँ…", "Database:": "डेटाबेस:", "Select database": "डेटाबेस का चयन करें", "Browse {name}": "ब्राउज़ करें {name}", "Browse table {name}": "तालिका ब्राउज़ करें {name}", "Edit table {name}": "तालिका संपादित करें {name}", "New Row": "नई पंक्ति", "Insert a new row": "एक नई पंक्ति सम्मिलित करें", "Indexes": "सूचकांक", "Foreign keys": "विदेशी कुंजियाँ", "Checks": "जाँच करता है", "Triggers": "ट्रिगर", "No secondary indexes defined.": "कोई द्वितीयक सूचकांक परिभाषित नहीं.", "No foreign keys defined.": "कोई विदेशी कुंजी परिभाषित नहीं.", "No checks defined.": "कोई चेक परिभाषित नहीं.", "No triggers defined.": "कोई ट्रिगर परिभाषित नहीं.", "Manage indexes": "अनुक्रमणिका प्रबंधित करें", "Add foreign key": "विदेशी कुंजी जोड़ें", "Add check": "चेक जोड़ें", "Add trigger": "ट्रिगर जोड़ें", "Columns": "कॉलम", "Sort": "क्रमबद्ध करें", "No entries.": "कोई प्रविष्टियाँ नहीं.", "Row count": "पंक्ति गिनती", "rows": "पंक्तियाँ", "row": "पंक्ति", "{count} rows": "{count} पंक्तियाँ", "{count} row": "{count} पंक्ति", "Tables per page": "प्रति पृष्ठ तालिकाएँ", "Databases per page": "प्रति पृष्ठ डेटाबेस", "tables": "टेबल", "databases": "डेटाबेस", "Showing {start}–{end} of {total} {unit}": "{start}-{end} में से {total} {unit} दिखा रहा है", "Page {number}": "पेज {number}", "View": "देखें", "No tables or views in this database.": "इस डेटाबेस में कोई तालिका या दृश्य नहीं.", "Select {name}": "{name} चुनें", "Select all tables": "सभी तालिकाओं का चयन करें", "Table name": "तालिका का नाम", "Database schema for {name}": "{name} के लिए डेटाबेस स्कीमा", "Schema": "स्कीमा", "Open {name}": "खोलें {name}", "No databases available.": "कोई डेटाबेस उपलब्ध नहीं है.", "Search operator": "ऑपरेटर खोजें", "Search across table data…": "तालिका डेटा में खोजें…", "Search table data": "तालिका डेटा खोजें", "Search": "खोजें", "Search…": "खोजें…", "Search table": "खोज तालिका", "All columns": "सभी कॉलम", "Column": "स्तम्भ", "Operator": "संचालिका", "Advanced": "उन्नत", "Advanced table filters": "उन्नत तालिका फ़िल्टर", "Export selected rows": "चयनित पंक्तियाँ निर्यात करें", "Selected rows": "चयनित पंक्तियाँ", "Save changes": "परिवर्तन सहेजें", "Click to edit value (Shift+click opens full edit form)": "मान संपादित करने के लिए क्लिक करें (Shift+क्लिक पूर्ण संपादन फॉर्म खोलता है)", "Save": "सहेजें", "Cancel": "रद्द करें", "Cancel editing this cell": "इस सेल का संपादन रद्द करें", "No rows in this table.": "इस तालिका में कोई पंक्तियाँ नहीं.", "Value": "मूल्य", "InnoDB (MySQL default)": "InnoDB (MySQL डिफ़ॉल्ट)", "InnoDB is selected by default (MySQL-compatible storage engine). A_I selects the auto-increment column. Add at least one column before saving.": "InnoDB डिफ़ॉल्ट रूप से चयनित है (MySQL-संगत स्टोरेज इंजन)। A_I ऑटो-इंक्रीमेंट कॉलम का चयन करता है। सहेजने से पहले कम से कम एक कॉलम जोड़ें.", "Add at least one column name before saving the table.": "तालिका सहेजने से पहले कम से कम एक कॉलम नाम जोड़ें।", "Enter SQL command…": "SQL कमांड दर्ज करें...", "SQL command": "एसक्यूएल कमांड", "Expand full query": "पूरी क्वेरी का विस्तार करें", "Collapse query": "क्वेरी संक्षिप्त करें", "Tables": "टेबल्स", "New view": "नया दृश्य", "New procedure": "नई प्रक्रिया", "New function": "नया कार्य", "New event": "नई घटना", "Edit": "संपादित करें", "Clone": "क्लोन", "Delete": "हटाएँ", "Toggle sidebar": "साइडबार टॉगल करें", "Adminer theme": "व्यवस्थापक विषय", "Adminer is free and developed by {author}. A donation helps support its development. {donate}": "व्यवस्थापक मुफ़्त है और {author} द्वारा विकसित किया गया है। एक दान इसके विकास में सहायता करता है। {donate}" };
  const bn = { "Select": "নির্বাচন করুন", "Account": "হিসাব", "System": "সিস্টেম", "Light": "আলো", "Dark": "অন্ধকার", "Language": "ভাষা", "Theme": "থিম", "Donate": "দান করুন", "Log out": "লগ আউট করুন", "Query": "প্রশ্ন", "New ...": "নতুন...", "New table": "নতুন টেবিল", "New query": "নতুন প্রশ্ন", "Import": "আমদানি", "Export": "রপ্তানি", "No tables in this database.": "এই ডাটাবেসে কোন টেবিল নেই।", "No matching tables.": "কোন মিল টেবিল.", "Search databases": "ডেটাবেস অনুসন্ধান করুন", "Search tables": "অনুসন্ধান সারণী", "Database navigation": "ডাটাবেস নেভিগেশন", "More actions": "আরো কর্ম", "Actions": "কর্ম", "Create database": "ডাটাবেস তৈরি করুন", "Open database {name}": "ডাটাবেস খুলুন {name}", "No matching databases.": "কোন মিল ডাটাবেস.", "Databases ({count})": "ডাটাবেস ({count})", "Tables ({count})": "টেবিল ({count})", "Logins": "লগইন", "Loading rows…": "সারি লোড হচ্ছে...", "No rows": "কোন সারি নেই", "Showing {start}–{end} of {total} rows": "{total} সারিগুলির মধ্যে {start}–{end} দেখানো হচ্ছে৷", "Rows per page": "প্রতি পৃষ্ঠায় সারি", "Previous page": "আগের পৃষ্ঠা", "Next page": "পরবর্তী পৃষ্ঠা", "Table structure sections": "টেবিল গঠন বিভাগ", "Table": "টেবিল", "Action": "অ্যাকশন", "Database": "ডাটাবেস", "Search actions and tables…": "অনুসন্ধান কর্ম এবং সারণী...", "Database:": "ডাটাবেস:", "Select database": "ডাটাবেস নির্বাচন করুন", "Browse {name}": "ব্রাউজ করুন {name}", "Browse table {name}": "টেবিল ব্রাউজ করুন {name}", "Edit table {name}": "সারণী সম্পাদনা করুন {name}", "New Row": "নতুন সারি", "Insert a new row": "একটি নতুন সারি ঢোকান", "Indexes": "সূচক", "Foreign keys": "বিদেশী কী", "Checks": "চেক করে", "Triggers": "ট্রিগার", "No secondary indexes defined.": "কোনো সেকেন্ডারি ইনডেক্স সংজ্ঞায়িত করা হয়নি।", "No foreign keys defined.": "কোন বিদেশী কী সংজ্ঞায়িত করা হয়নি।", "No checks defined.": "কোন চেক সংজ্ঞায়িত.", "No triggers defined.": "কোন ট্রিগার সংজ্ঞায়িত.", "Manage indexes": "সূচী পরিচালনা করুন", "Add foreign key": "বিদেশী কী যোগ করুন", "Add check": "চেক যোগ করুন", "Add trigger": "ট্রিগার যোগ করুন", "Columns": "কলাম", "Sort": "সাজান", "No entries.": "কোন এন্ট্রি নেই.", "Row count": "সারি গণনা", "rows": "সারি", "row": "সারি", "{count} rows": "{count} সারি", "{count} row": "{count} সারি", "Tables per page": "পৃষ্ঠা প্রতি টেবিল", "Databases per page": "প্রতি পৃষ্ঠায় ডেটাবেস", "tables": "টেবিল", "databases": "ডাটাবেস", "Showing {start}–{end} of {total} {unit}": "দেখানো হচ্ছে {start}–{end} এর মধ্যে {total} {unit}", "Page {number}": "পৃষ্ঠা {number}", "View": "দেখুন", "No tables or views in this database.": "এই ডাটাবেসে কোন টেবিল বা ভিউ নেই।", "Select {name}": "নির্বাচন করুন {name}", "Select all tables": "সমস্ত টেবিল নির্বাচন করুন", "Table name": "টেবিলের নাম", "Database schema for {name}": "{name} এর জন্য ডাটাবেস স্কিমা", "Schema": "স্কিমা", "Open {name}": "খুলুন {name}", "No databases available.": "কোন ডাটাবেস উপলব্ধ.", "Search operator": "অনুসন্ধান অপারেটর", "Search across table data…": "সারণী ডেটা জুড়ে অনুসন্ধান করুন...", "Search table data": "টেবিল ডেটা অনুসন্ধান করুন", "Search": "অনুসন্ধান করুন", "Search…": "অনুসন্ধান…", "Search table": "অনুসন্ধান টেবিল", "All columns": "সমস্ত কলাম", "Column": "কলাম", "Operator": "অপারেটর", "Advanced": "উন্নত", "Advanced table filters": "উন্নত টেবিল ফিল্টার", "Export selected rows": "নির্বাচিত সারি রপ্তানি করুন", "Selected rows": "নির্বাচিত সারি", "Save changes": "পরিবর্তনগুলি সংরক্ষণ করুন", "Click to edit value (Shift+click opens full edit form)": "মান সম্পাদনা করতে ক্লিক করুন (Shift+ক্লিক সম্পূর্ণ সম্পাদনা ফর্ম খোলে)", "Save": "সংরক্ষণ করুন", "Cancel": "বাতিল করুন", "Cancel editing this cell": "এই সেল সম্পাদনা বাতিল করুন", "No rows in this table.": "এই টেবিলে কোনো সারি নেই।", "Value": "মান", "InnoDB (MySQL default)": "InnoDB (MySQL ডিফল্ট)", "InnoDB is selected by default (MySQL-compatible storage engine). A_I selects the auto-increment column. Add at least one column before saving.": "InnoDB ডিফল্টরূপে নির্বাচিত (MySQL- সামঞ্জস্যপূর্ণ স্টোরেজ ইঞ্জিন)। A_I স্বয়ংক্রিয়-বৃদ্ধি কলাম নির্বাচন করে। সংরক্ষণ করার আগে অন্তত একটি কলাম যোগ করুন।", "Add at least one column name before saving the table.": "টেবিল সেভ করার আগে অন্তত একটি কলামের নাম যোগ করুন।", "Enter SQL command…": "এসকিউএল কমান্ড লিখুন...", "SQL command": "এসকিউএল কমান্ড", "Expand full query": "সম্পূর্ণ ক্যোয়ারী প্রসারিত করুন", "Collapse query": "ক্যোয়ারী সঙ্কুচিত করুন", "Tables": "টেবিল", "New view": "নতুন ভিউ", "New procedure": "নতুন পদ্ধতি", "New function": "নতুন ফাংশন", "New event": "নতুন ঘটনা", "Edit": "সম্পাদনা করুন", "Clone": "ক্লোন", "Delete": "মুছে দিন", "Toggle sidebar": "সাইডবার টগল করুন", "Adminer theme": "প্রশাসক থিম", "Adminer is free and developed by {author}. A donation helps support its development. {donate}": "প্রশাসক বিনামূল্যে এবং {author} দ্বারা বিকাশিত। একটি অনুদান এর উন্নয়নে সহায়তা করে। {donate}" };
  const ta = { "Select": "தேர்ந்தெடு", "Account": "கணக்கு", "System": "அமைப்பு", "Light": "ஒளி", "Dark": "இருள்", "Language": "மொழி", "Theme": "தீம்", "Donate": "தானம் செய்", "Log out": "வெளியேறு", "Query": "வினவு", "New ...": "புதிய...", "New table": "புதிய அட்டவணை", "New query": "புதிய வினா", "Import": "இறக்குமதி", "Export": "ஏற்றுமதி", "No tables in this database.": "இந்த தரவுத்தளத்தில் அட்டவணைகள் இல்லை.", "No matching tables.": "பொருந்தக்கூடிய அட்டவணைகள் இல்லை.", "Search databases": "தரவுத்தளங்களைத் தேடுங்கள்", "Search tables": "தேடல் அட்டவணைகள்", "Database navigation": "தரவுத்தள வழிசெலுத்தல்", "More actions": "மேலும் செயல்கள்", "Actions": "செயல்கள்", "Create database": "தரவுத்தளத்தை உருவாக்கவும்", "Open database {name}": "தரவுத்தளத்தைத் திற {name}", "No matching databases.": "பொருந்தக்கூடிய தரவுத்தளங்கள் இல்லை.", "Databases ({count})": "தரவுத்தளங்கள் ({count})", "Tables ({count})": "அட்டவணைகள் ({count})", "Logins": "உள்நுழைவுகள்", "Loading rows…": "வரிசைகளை ஏற்றுகிறது…", "No rows": "வரிசைகள் இல்லை", "Showing {start}–{end} of {total} rows": "{total} வரிசைகளில் {start}–{end} காட்டுகிறது", "Rows per page": "ஒரு பக்கத்திற்கு வரிசைகள்", "Previous page": "முந்தைய பக்கம்", "Next page": "அடுத்த பக்கம்", "Table structure sections": "அட்டவணை கட்டமைப்பு பிரிவுகள்", "Table": "அட்டவணை", "Action": "செயல்", "Database": "தரவுத்தளம்", "Search actions and tables…": "தேடல் செயல்கள் மற்றும் அட்டவணைகள்…", "Database:": "தரவுத்தளம்:", "Select database": "தரவுத்தளத்தைத் தேர்ந்தெடுக்கவும்", "Browse {name}": "உலாவவும் {name}", "Browse table {name}": "அட்டவணையை உலாவவும் {name}", "Edit table {name}": "அட்டவணையைத் திருத்து {name}", "New Row": "புதிய வரிசை", "Insert a new row": "புதிய வரிசையைச் செருகவும்", "Indexes": "குறியீடுகள்", "Foreign keys": "வெளிநாட்டு விசைகள்", "Checks": "காசோலைகள்", "Triggers": "தூண்டுகிறது", "No secondary indexes defined.": "இரண்டாம் நிலை குறியீடுகள் வரையறுக்கப்படவில்லை.", "No foreign keys defined.": "வெளிநாட்டு விசைகள் எதுவும் வரையறுக்கப்படவில்லை.", "No checks defined.": "காசோலைகள் வரையறுக்கப்படவில்லை.", "No triggers defined.": "தூண்டுதல்கள் எதுவும் வரையறுக்கப்படவில்லை.", "Manage indexes": "குறியீடுகளை நிர்வகிக்கவும்", "Add foreign key": "வெளிநாட்டு விசையைச் சேர்க்கவும்", "Add check": "காசோலையைச் சேர்க்கவும்", "Add trigger": "தூண்டுதலைச் சேர்க்கவும்", "Columns": "நெடுவரிசைகள்", "Sort": "வரிசைப்படுத்து", "No entries.": "உள்ளீடுகள் இல்லை.", "Row count": "வரிசை எண்ணிக்கை", "rows": "வரிசைகள்", "row": "வரிசை", "{count} rows": "{count} வரிசைகள்", "{count} row": "{count} வரிசை", "Tables per page": "ஒரு பக்கத்திற்கு அட்டவணைகள்", "Databases per page": "ஒரு பக்கத்திற்கு தரவுத்தளங்கள்", "tables": "அட்டவணைகள்", "databases": "தரவுத்தளங்கள்", "Showing {start}–{end} of {total} {unit}": "{total} {unit} இல் {start}–{end} காட்டுகிறது", "Page {number}": "பக்கம் {number}", "View": "காண்க", "No tables or views in this database.": "இந்த தரவுத்தளத்தில் அட்டவணைகள் அல்லது காட்சிகள் இல்லை.", "Select {name}": "தேர்ந்தெடு {name}", "Select all tables": "அனைத்து அட்டவணைகளையும் தேர்ந்தெடுக்கவும்", "Table name": "அட்டவணை பெயர்", "Database schema for {name}": "{name} க்கான தரவுத்தளத் திட்டம்", "Schema": "திட்டம்", "Open {name}": "திற {name}", "No databases available.": "தரவுத்தளங்கள் இல்லை.", "Search operator": "தேடல் ஆபரேட்டர்", "Search across table data…": "டேபிள் டேட்டா முழுவதும் தேடுங்கள்...", "Search table data": "அட்டவணைத் தரவைத் தேடுங்கள்", "Search": "தேடு", "Search…": "தேடு…", "Search table": "தேடல் அட்டவணை", "All columns": "அனைத்து நெடுவரிசைகளும்", "Column": "நெடுவரிசை", "Operator": "ஆபரேட்டர்", "Advanced": "மேம்பட்டது", "Advanced table filters": "மேம்பட்ட அட்டவணை வடிப்பான்கள்", "Export selected rows": "தேர்ந்தெடுக்கப்பட்ட வரிசைகளை ஏற்றுமதி செய்யவும்", "Selected rows": "தேர்ந்தெடுக்கப்பட்ட வரிசைகள்", "Save changes": "மாற்றங்களைச் சேமிக்கவும்", "Click to edit value (Shift+click opens full edit form)": "மதிப்பைத் திருத்த கிளிக் செய்யவும் (Shift+click full edit form திறக்கும்)", "Save": "சேமிக்கவும்", "Cancel": "ரத்து செய்", "Cancel editing this cell": "இந்தக் கலத்தைத் திருத்துவதை ரத்துசெய்", "No rows in this table.": "இந்த அட்டவணையில் வரிசைகள் இல்லை.", "Value": "மதிப்பு", "InnoDB (MySQL default)": "InnoDB (MySQL இயல்புநிலை)", "InnoDB is selected by default (MySQL-compatible storage engine). A_I selects the auto-increment column. Add at least one column before saving.": "InnoDB இயல்பாக தேர்ந்தெடுக்கப்பட்டது (MySQL-இணக்கமான சேமிப்பக இயந்திரம்). A_I தானியங்கு அதிகரிப்பு நெடுவரிசையைத் தேர்ந்தெடுக்கிறது. சேமிப்பதற்கு முன் குறைந்தது ஒரு நெடுவரிசையைச் சேர்க்கவும்.", "Add at least one column name before saving the table.": "அட்டவணையைச் சேமிப்பதற்கு முன் குறைந்தது ஒரு நெடுவரிசைப் பெயரைச் சேர்க்கவும்.", "Enter SQL command…": "SQL கட்டளையை உள்ளிடவும்…", "SQL command": "SQL கட்டளை", "Expand full query": "முழு வினவலையும் விரிவாக்கு", "Collapse query": "வினவலைச் சுருக்கு", "Tables": "அட்டவணைகள்", "New view": "புதிய பார்வை", "New procedure": "புதிய நடைமுறை", "New function": "புதிய செயல்பாடு", "New event": "புதிய நிகழ்வு", "Edit": "திருத்தவும்", "Clone": "குளோன்", "Delete": "நீக்கு", "Toggle sidebar": "பக்கப்பட்டியை நிலைமாற்று", "Adminer theme": "நிர்வாகி தீம்", "Adminer is free and developed by {author}. A donation helps support its development. {donate}": "நிர்வாகி இலவசம் மற்றும் உருவாக்கியது {author}. ஒரு நன்கொடை அதன் வளர்ச்சிக்கு உதவுகிறது. {donate}" };
  const th = { "Select": "เลือก", "Account": "บัญชี", "System": "ระบบ", "Light": "เบา", "Dark": "มืด", "Language": "ภาษา", "Theme": "ธีม", "Donate": "บริจาค", "Log out": "ออกจากระบบ", "Query": "แบบสอบถาม", "New ...": "ใหม่...", "New table": "ตารางใหม่", "New query": "แบบสอบถามใหม่", "Import": "นำเข้า", "Export": "ส่งออก", "No tables in this database.": "ไม่มีตารางในฐานข้อมูลนี้", "No matching tables.": "ไม่มีตารางที่ตรงกัน", "Search databases": "ค้นหาฐานข้อมูล", "Search tables": "ค้นหาตาราง", "Database navigation": "การนำทางฐานข้อมูล", "More actions": "การดำเนินการเพิ่มเติม", "Actions": "การดำเนินการ", "Create database": "สร้างฐานข้อมูล", "Open database {name}": "เปิดฐานข้อมูล {name}", "No matching databases.": "ไม่มีฐานข้อมูลที่ตรงกัน", "Databases ({count})": "ฐานข้อมูล ({count})", "Tables ({count})": "ตาราง ({count})", "Logins": "เข้าสู่ระบบ", "Loading rows…": "กำลังโหลดแถว...", "No rows": "ไม่มีแถว", "Showing {start}–{end} of {total} rows": "กำลังแสดง {start}–{end} จาก {total} แถว", "Rows per page": "แถวต่อหน้า", "Previous page": "หน้าก่อน", "Next page": "หน้าถัดไป", "Table structure sections": "ส่วนโครงสร้างตาราง", "Table": "ตาราง", "Action": "การดำเนินการ", "Database": "ฐานข้อมูล", "Search actions and tables…": "ค้นหาการดำเนินการและตาราง...", "Database:": "ฐานข้อมูล:", "Select database": "เลือกฐานข้อมูล", "Browse {name}": "เรียกดู {name}", "Browse table {name}": "เรียกดูตาราง {name}", "Edit table {name}": "แก้ไขตาราง {name}", "New Row": "แถวใหม่", "Insert a new row": "แทรกแถวใหม่", "Indexes": "ดัชนี", "Foreign keys": "กุญแจต่างประเทศ", "Checks": "เช็ค", "Triggers": "ทริกเกอร์", "No secondary indexes defined.": "ไม่มีการกำหนดดัชนีรอง", "No foreign keys defined.": "ไม่มีการกำหนดคีย์ต่างประเทศ", "No checks defined.": "ไม่มีการกำหนดเช็ค", "No triggers defined.": "ไม่มีการกำหนดทริกเกอร์", "Manage indexes": "จัดการดัชนี", "Add foreign key": "เพิ่มคีย์ต่างประเทศ", "Add check": "เพิ่มเช็ค", "Add trigger": "เพิ่มทริกเกอร์", "Columns": "คอลัมน์", "Sort": "จัดเรียง", "No entries.": "ไม่มีรายการ", "Row count": "การนับแถว", "rows": "แถว", "row": "แถว", "{count} rows": "{count} แถว", "{count} row": "{count} แถว", "Tables per page": "ตารางต่อหน้า", "Databases per page": "ฐานข้อมูลต่อหน้า", "tables": "ตาราง", "databases": "ฐานข้อมูล", "Showing {start}–{end} of {total} {unit}": "กำลังแสดง {start}–{end} จาก {total} {unit}", "Page {number}": "หน้า {number}", "View": "ดู", "No tables or views in this database.": "ไม่มีตารางหรือมุมมองในฐานข้อมูลนี้", "Select {name}": "เลือก {name}", "Select all tables": "เลือกตารางทั้งหมด", "Table name": "ชื่อตาราง", "Database schema for {name}": "สคีมาฐานข้อมูลสำหรับ {name}", "Schema": "สคีมา", "Open {name}": "เปิด {name}", "No databases available.": "ไม่มีฐานข้อมูล", "Search operator": "โอเปอเรเตอร์การค้นหา", "Search across table data…": "ค้นหาข้อมูลในตาราง...", "Search table data": "ค้นหาข้อมูลตาราง", "Search": "ค้นหา", "Search…": "ค้นหา...", "Search table": "ค้นหาตาราง", "All columns": "คอลัมน์ทั้งหมด", "Column": "คอลัมน์", "Operator": "ผู้ดำเนินการ", "Advanced": "ขั้นสูง", "Advanced table filters": "ตัวกรองตารางขั้นสูง", "Export selected rows": "ส่งออกแถวที่เลือก", "Selected rows": "แถวที่เลือก", "Save changes": "บันทึกการเปลี่ยนแปลง", "Click to edit value (Shift+click opens full edit form)": "คลิกเพื่อแก้ไขค่า (Shift+คลิกจะเปิดแบบฟอร์มแก้ไขแบบเต็ม)", "Save": "บันทึก", "Cancel": "ยกเลิก", "Cancel editing this cell": "ยกเลิกการแก้ไขเซลล์นี้", "No rows in this table.": "ไม่มีแถวในตารางนี้", "Value": "ความคุ้มค่า", "InnoDB (MySQL default)": "InnoDB (ค่าเริ่มต้นของ MySQL)", "InnoDB is selected by default (MySQL-compatible storage engine). A_I selects the auto-increment column. Add at least one column before saving.": "InnoDB ถูกเลือกตามค่าเริ่มต้น (เอ็นจิ้นการจัดเก็บที่เข้ากันได้กับ MySQL) A_I เลือกคอลัมน์เพิ่มอัตโนมัติ เพิ่มอย่างน้อยหนึ่งคอลัมน์ก่อนบันทึก", "Add at least one column name before saving the table.": "เพิ่มชื่อคอลัมน์อย่างน้อยหนึ่งชื่อก่อนที่จะบันทึกตาราง", "Enter SQL command…": "ป้อนคำสั่ง SQL...", "SQL command": "คำสั่ง SQL", "Expand full query": "ขยายการค้นหาแบบเต็ม", "Collapse query": "ยุบแบบสอบถาม", "Tables": "ตาราง", "New view": "มุมมองใหม่", "New procedure": "ขั้นตอนใหม่", "New function": "ฟังก์ชั่นใหม่", "New event": "กิจกรรมใหม่", "Edit": "แก้ไข", "Clone": "โคลน", "Delete": "ลบ", "Toggle sidebar": "สลับแถบด้านข้าง", "Adminer theme": "ธีมผู้ดูแลระบบ", "Adminer is free and developed by {author}. A donation helps support its development. {donate}": "ผู้ดูแลระบบเป็นอิสระและพัฒนาโดย {author} การบริจาคช่วยสนับสนุนการพัฒนา {donate}" };
  const ka = { "Select": "აირჩიეთ", "Account": "ანგარიში", "System": "სისტემა", "Light": "სინათლე", "Dark": "ბნელი", "Language": "ენა", "Theme": "თემა", "Donate": "შემოწირულობა", "Log out": "გასვლა", "Query": "შეკითხვა", "New ...": "ახალი...", "New table": "ახალი მაგიდა", "New query": "ახალი შეკითხვა", "Import": "იმპორტი", "Export": "ექსპორტი", "No tables in this database.": "ამ მონაცემთა ბაზაში ცხრილები არ არის.", "No matching tables.": "შესატყვისი ცხრილები არ არის.", "Search databases": "მოძებნეთ მონაცემთა ბაზები", "Search tables": "ცხრილების ძიება", "Database navigation": "მონაცემთა ბაზის ნავიგაცია", "More actions": "მეტი მოქმედებები", "Actions": "მოქმედებები", "Create database": "მონაცემთა ბაზის შექმნა", "Open database {name}": "მონაცემთა ბაზის გახსნა {name}", "No matching databases.": "შესაბამისი მონაცემთა ბაზები არ არის.", "Databases ({count})": "მონაცემთა ბაზები ({count})", "Tables ({count})": "ცხრილები ({count})", "Logins": "შესვლა", "Loading rows…": "იტვირთება რიგები…", "No rows": "რიგები არ არის", "Showing {start}–{end} of {total} rows": "ნაჩვენებია {start}–{end} {total} მწკრივიდან", "Rows per page": "რიგები თითო გვერდზე", "Previous page": "წინა გვერდი", "Next page": "შემდეგი გვერდი", "Table structure sections": "მაგიდის სტრუქტურის სექციები", "Table": "მაგიდა", "Action": "მოქმედება", "Database": "მონაცემთა ბაზა", "Search actions and tables…": "მოძებნეთ მოქმედებები და ცხრილები…", "Database:": "მონაცემთა ბაზა:", "Select database": "აირჩიეთ მონაცემთა ბაზა", "Browse {name}": "დათვალიერება {name}", "Browse table {name}": "ცხრილის დათვალიერება {name}", "Edit table {name}": "ცხრილის რედაქტირება {name}", "New Row": "ახალი რიგი", "Insert a new row": "ჩადეთ ახალი მწკრივი", "Indexes": "ინდექსები", "Foreign keys": "უცხოური გასაღებები", "Checks": "ჩეკები", "Triggers": "ტრიგერები", "No secondary indexes defined.": "მეორადი ინდექსები არ არის განსაზღვრული.", "No foreign keys defined.": "არ არის განსაზღვრული უცხოური გასაღებები.", "No checks defined.": "შემოწმებები არ არის განსაზღვრული.", "No triggers defined.": "არ არის განსაზღვრული ტრიგერები.", "Manage indexes": "ინდექსების მართვა", "Add foreign key": "დაამატეთ უცხო გასაღები", "Add check": "ჩეკის დამატება", "Add trigger": "ტრიგერის დამატება", "Columns": "სვეტები", "Sort": "დალაგება", "No entries.": "ჩანაწერები არ არის.", "Row count": "მწკრივების რაოდენობა", "rows": "რიგები", "row": "რიგი", "{count} rows": "{count} რიგები", "{count} row": "{count} მწკრივი", "Tables per page": "ცხრილები თითო გვერდზე", "Databases per page": "მონაცემთა ბაზები თითო გვერდზე", "tables": "მაგიდები", "databases": "მონაცემთა ბაზები", "Showing {start}–{end} of {total} {unit}": "ნაჩვენებია {start}–{end} {total} {unit}-დან", "Page {number}": "გვერდი {number}", "View": "ხედი", "No tables or views in this database.": "ამ მონაცემთა ბაზაში ცხრილები ან ხედები არ არის.", "Select {name}": "აირჩიეთ {name}", "Select all tables": "აირჩიეთ ყველა ცხრილი", "Table name": "მაგიდის სახელი", "Database schema for {name}": "მონაცემთა ბაზის სქემა {name}-ისთვის", "Schema": "სქემა", "Open {name}": "გახსნა {name}", "No databases available.": "მონაცემთა ბაზა არ არის ხელმისაწვდომი.", "Search operator": "საძიებო ოპერატორი", "Search across table data…": "ცხრილის მონაცემების ძიება…", "Search table data": "ცხრილის მონაცემების ძიება", "Search": "ძიება", "Search…": "ძიება…", "Search table": "საძიებო ცხრილი", "All columns": "ყველა სვეტი", "Column": "სვეტი", "Operator": "ოპერატორი", "Advanced": "გაფართოებული", "Advanced table filters": "მაგიდის გაფართოებული ფილტრები", "Export selected rows": "არჩეული რიგების ექსპორტი", "Selected rows": "არჩეული რიგები", "Save changes": "ცვლილებების შენახვა", "Click to edit value (Shift+click opens full edit form)": "დააწკაპუნეთ მნიშვნელობის შესაცვლელად (Shift+click ხსნის სრული რედაქტირების ფორმას)", "Save": "შენახვა", "Cancel": "გაუქმება", "Cancel editing this cell": "გააუქმეთ ამ უჯრედის რედაქტირება", "No rows in this table.": "ამ ცხრილში რიგები არ არის.", "Value": "ღირებულება", "InnoDB (MySQL default)": "InnoDB (MySQL ნაგულისხმევი)", "InnoDB is selected by default (MySQL-compatible storage engine). A_I selects the auto-increment column. Add at least one column before saving.": "InnoDB არჩეულია ნაგულისხმევად (MySQL-თავსებადი შენახვის ძრავა). A_I ირჩევს ავტომატური გაზრდის სვეტს. შენახვამდე დაამატეთ მინიმუმ ერთი სვეტი.", "Add at least one column name before saving the table.": "ცხრილის შენახვამდე დაამატეთ მინიმუმ ერთი სვეტის სახელი.", "Enter SQL command…": "შეიყვანეთ SQL ბრძანება…", "SQL command": "SQL ბრძანება", "Expand full query": "გააფართოვეთ სრული მოთხოვნა", "Collapse query": "მოთხოვნის ჩაკეცვა", "Tables": "მაგიდები", "New view": "ახალი ხედი", "New procedure": "ახალი პროცედურა", "New function": "ახალი ფუნქცია", "New event": "ახალი ღონისძიება", "Edit": "რედაქტირება", "Clone": "კლონი", "Delete": "წაშლა", "Toggle sidebar": "გვერდითი ზოლის გადართვა", "Adminer theme": "ადმინისტრატორის თემა", "Adminer is free and developed by {author}. A donation helps support its development. {donate}": "Adminer უფასოა და შექმნილია {author}-ის მიერ. შემოწირულობა ხელს უწყობს მის განვითარებას. {donate}" };
  const ja = { "Select": "選択", "Account": "アカウント", "System": "システム", "Light": "ライト", "Dark": "暗い", "Language": "言語", "Theme": "テーマ", "Donate": "寄付する", "Log out": "ログアウト", "Query": "クエリ", "New ...": "新しい...", "New table": "新しいテーブル", "New query": "新しいクエリ", "Import": "インポート", "Export": "エクスポート", "No tables in this database.": "このデータベースにはテーブルがありません。", "No matching tables.": "一致するテーブルがありません。", "Search databases": "データベースの検索", "Search tables": "検索テーブル", "Database navigation": "データベースのナビゲーション", "More actions": "さらなるアクション", "Actions": "アクション", "Create database": "データベースの作成", "Open database {name}": "データベース {name} を開く", "No matching databases.": "一致するデータベースがありません。", "Databases ({count})": "データベース ({count})", "Tables ({count})": "テーブル ({count})", "Logins": "ログイン", "Loading rows…": "行を読み込み中…", "No rows": "行がありません", "Showing {start}–{end} of {total} rows": "{total} 行中 {start} ～ {end} を表示しています", "Rows per page": "ページあたりの行数", "Previous page": "前のページへ", "Next page": "次のページ", "Table structure sections": "テーブル構造のセクション", "Table": "テーブル", "Action": "アクション", "Database": "データベース", "Search actions and tables…": "アクションとテーブルを検索…", "Database:": "データベース:", "Select database": "データベースの選択", "Browse {name}": "{name} を参照", "Browse table {name}": "テーブル {name} を参照", "Edit table {name}": "テーブル {name} を編集します", "New Row": "新しい行", "Insert a new row": "新しい行を挿入", "Indexes": "インデックス", "Foreign keys": "外部キー", "Checks": "小切手", "Triggers": "トリガー", "No secondary indexes defined.": "セカンダリインデックスが定義されていません。", "No foreign keys defined.": "外部キーが定義されていません。", "No checks defined.": "チェックが定義されていません。", "No triggers defined.": "トリガーが定義されていません。", "Manage indexes": "インデックスの管理", "Add foreign key": "外部キーを追加する", "Add check": "チェックを追加", "Add trigger": "トリガーの追加", "Columns": "コラム", "Sort": "並べ替え", "No entries.": "エントリーはありません。", "Row count": "行数", "rows": "行", "row": "行", "{count} rows": "{count} 行", "{count} row": "{count}行", "Tables per page": "ページごとの表数", "Databases per page": "ページごとのデータベース数", "tables": "テーブル", "databases": "データベース", "Showing {start}–{end} of {total} {unit}": "{total} {unit} の {start} ～ {end} を表示しています", "Page {number}": "ページ {number}", "View": "見る", "No tables or views in this database.": "このデータベースにはテーブルまたはビューがありません。", "Select {name}": "{name}を選択してください", "Select all tables": "すべてのテーブルを選択します", "Table name": "テーブル名", "Database schema for {name}": "{name} のデータベース スキーマ", "Schema": "スキーマ", "Open {name}": "{name} を開きます", "No databases available.": "利用可能なデータベースがありません。", "Search operator": "検索演算子", "Search across table data…": "テーブルデータ全体を検索…", "Search table data": "テーブルデータの検索", "Search": "検索", "Search…": "検索…", "Search table": "検索テーブル", "All columns": "すべての列", "Column": "コラム", "Operator": "オペレーター", "Advanced": "上級者向け", "Advanced table filters": "高度なテーブルフィルター", "Export selected rows": "選択した行をエクスポートする", "Selected rows": "選択された行", "Save changes": "変更を保存する", "Click to edit value (Shift+click opens full edit form)": "クリックして値を編集します (Shift+クリックすると完全な編集フォームが開きます)", "Save": "保存", "Cancel": "キャンセル", "Cancel editing this cell": "このセルの編集をキャンセルします", "No rows in this table.": "このテーブルには行がありません。", "Value": "値", "InnoDB (MySQL default)": "InnoDB (MySQL デフォルト)", "InnoDB is selected by default (MySQL-compatible storage engine). A_I selects the auto-increment column. Add at least one column before saving.": "InnoDB はデフォルトで選択されています (MySQL 互換のストレージ エンジン)。 A_I は自動インクリメント列を選択します。保存する前に少なくとも 1 つの列を追加してください。", "Add at least one column name before saving the table.": "テーブルを保存する前に、少なくとも 1 つの列名を追加します。", "Enter SQL command…": "SQLコマンドを入力してください…", "SQL command": "SQLコマンド", "Expand full query": "完全なクエリを展開する", "Collapse query": "クエリを折りたたむ", "Tables": "テーブル", "New view": "新しいビュー", "New procedure": "新しい手順", "New function": "新機能", "New event": "新しいイベント", "Edit": "編集", "Clone": "クローン", "Delete": "削除", "Toggle sidebar": "サイドバーの切り替え", "Adminer theme": "管理者のテーマ", "Adminer is free and developed by {author}. A donation helps support its development. {donate}": "管理者は無料で、{author} によって開発されました。寄付はその発展を支援するのに役立ちます。 {donate}" };
  const zh = { "Select": "选择", "Account": "账户", "System": "系统", "Light": "光", "Dark": "黑暗", "Language": "语言", "Theme": "主题", "Donate": "捐赠", "Log out": "退出", "Query": "查询", "New ...": "新...", "New table": "新表", "New query": "新查询", "Import": "进口", "Export": "出口", "No tables in this database.": "该数据库中没有表。", "No matching tables.": "没有匹配的表。", "Search databases": "搜索数据库", "Search tables": "搜索表", "Database navigation": "数据库导航", "More actions": "更多行动", "Actions": "行动", "Create database": "创建数据库", "Open database {name}": "打开数据库{name}", "No matching databases.": "没有匹配的数据库。", "Databases ({count})": "数据库 ({count})", "Tables ({count})": "表 ({count})", "Logins": "登录", "Loading rows…": "正在加载行...", "No rows": "没有行", "Showing {start}–{end} of {total} rows": "显示 {start}–{end} 行，共 {total} 行", "Rows per page": "每页行数", "Previous page": "上一页", "Next page": "下一页", "Table structure sections": "表结构部分", "Table": "表", "Action": "行动", "Database": "数据库", "Search actions and tables…": "搜索操作和表格...", "Database:": "数据库：", "Select database": "选择数据库", "Browse {name}": "浏览{name}", "Browse table {name}": "浏览表{name}", "Edit table {name}": "编辑表 {name}", "New Row": "新行", "Insert a new row": "插入新行", "Indexes": "索引", "Foreign keys": "外键", "Checks": "支票", "Triggers": "触发器", "No secondary indexes defined.": "未定义二级索引。", "No foreign keys defined.": "没有定义外键。", "No checks defined.": "没有定义检查。", "No triggers defined.": "没有定义触发器。", "Manage indexes": "管理索引", "Add foreign key": "添加外键", "Add check": "添加支票", "Add trigger": "添加触发器", "Columns": "专栏", "Sort": "排序", "No entries.": "没有条目。", "Row count": "行数", "rows": "行", "row": "行", "{count} rows": "{count} 行", "{count} row": "{count} 行", "Tables per page": "每页表格数", "Databases per page": "每页数据库数", "tables": "桌子", "databases": "数据库", "Showing {start}–{end} of {total} {unit}": "显示 {total} {unit} 的 {start}–{end}", "Page {number}": "页 {number}", "View": "查看", "No tables or views in this database.": "此数据库中没有表或视图。", "Select {name}": "选择{name}", "Select all tables": "选择所有表", "Table name": "表名", "Database schema for {name}": "{name} 的数据库架构", "Schema": "模式", "Open {name}": "打开{name}", "No databases available.": "没有可用的数据库。", "Search operator": "搜索运算符", "Search across table data…": "跨表数据搜索...", "Search table data": "搜索表数据", "Search": "搜索", "Search…": "搜索...", "Search table": "搜索表", "All columns": "所有栏目", "Column": "专栏", "Operator": "操作员", "Advanced": "高级", "Advanced table filters": "高级表格过滤器", "Export selected rows": "导出选定的行", "Selected rows": "选定的行", "Save changes": "保存更改", "Click to edit value (Shift+click opens full edit form)": "单击以编辑值（Shift+单击打开完整的编辑表单）", "Save": "保存", "Cancel": "取消", "Cancel editing this cell": "取消编辑该单元格", "No rows in this table.": "该表中没有行。", "Value": "价值", "InnoDB (MySQL default)": "InnoDB（MySQL 默认）", "InnoDB is selected by default (MySQL-compatible storage engine). A_I selects the auto-increment column. Add at least one column before saving.": "默认选择InnoDB（兼容MySQL的存储引擎）。 A_I 选择自动增量列。保存前至少添加一列。", "Add at least one column name before saving the table.": "保存表之前至少添加一个列名。", "Enter SQL command…": "输入SQL命令...", "SQL command": "SQL命令", "Expand full query": "展开完整查询", "Collapse query": "折叠查询", "Tables": "表格", "New view": "新观点", "New procedure": "新程序", "New function": "新功能", "New event": "新活动", "Edit": "编辑", "Clone": "克隆", "Delete": "删除", "Toggle sidebar": "切换侧边栏", "Adminer theme": "管理员主题", "Adminer is free and developed by {author}. A donation helps support its development. {donate}": "Adminer 是免费的，由 {author} 开发。捐款有助于支持其发展。 {donate}" };
  const ko = { "Select": "선택", "Account": "계정", "System": "시스템", "Light": "빛", "Dark": "어둠", "Language": "언어", "Theme": "테마", "Donate": "기부", "Log out": "로그아웃", "Query": "쿼리", "New ...": "새로운 ...", "New table": "새 테이블", "New query": "새 쿼리", "Import": "가져오기", "Export": "수출", "No tables in this database.": "이 데이터베이스에는 테이블이 없습니다.", "No matching tables.": "일치하는 테이블이 없습니다.", "Search databases": "데이터베이스 검색", "Search tables": "테이블 검색", "Database navigation": "데이터베이스 탐색", "More actions": "추가 작업", "Actions": "작업", "Create database": "데이터베이스 생성", "Open database {name}": "데이터베이스 {name} 열기", "No matching databases.": "일치하는 데이터베이스가 없습니다.", "Databases ({count})": "데이터베이스 ({count})", "Tables ({count})": "테이블({count})", "Logins": "로그인", "Loading rows…": "행 로드 중…", "No rows": "행 없음", "Showing {start}–{end} of {total} rows": "{total}개 행 중 {start}~{end}개 표시 중", "Rows per page": "페이지당 행 수", "Previous page": "이전 페이지", "Next page": "다음 페이지", "Table structure sections": "테이블 구조 섹션", "Table": "테이블", "Action": "액션", "Database": "데이터베이스", "Search actions and tables…": "작업 및 테이블 검색…", "Database:": "데이터베이스:", "Select database": "데이터베이스 선택", "Browse {name}": "{name} 찾아보기", "Browse table {name}": "테이블 {name} 찾아보기", "Edit table {name}": "테이블 {name} 편집", "New Row": "새 행", "Insert a new row": "새 행 삽입", "Indexes": "인덱스", "Foreign keys": "외래 키", "Checks": "수표", "Triggers": "트리거", "No secondary indexes defined.": "정의된 보조 인덱스가 없습니다.", "No foreign keys defined.": "정의된 외래 키가 없습니다.", "No checks defined.": "정의된 검사가 없습니다.", "No triggers defined.": "정의된 트리거가 없습니다.", "Manage indexes": "인덱스 관리", "Add foreign key": "외래 키 추가", "Add check": "수표 추가", "Add trigger": "트리거 추가", "Columns": "열", "Sort": "정렬", "No entries.": "항목이 없습니다.", "Row count": "행 개수", "rows": "행", "row": "행", "{count} rows": "{count} 행", "{count} row": "{count} 행", "Tables per page": "페이지당 테이블", "Databases per page": "페이지당 데이터베이스", "tables": "테이블", "databases": "데이터베이스", "Showing {start}–{end} of {total} {unit}": "{total} {unit} 중 {start}~{end} 표시 중", "Page {number}": "페이지 {number}", "View": "보기", "No tables or views in this database.": "이 데이터베이스에는 테이블이나 뷰가 없습니다.", "Select {name}": "{name}을 선택하세요", "Select all tables": "모든 테이블 선택", "Table name": "테이블 이름", "Database schema for {name}": "{name}에 대한 데이터베이스 스키마", "Schema": "스키마", "Open {name}": "{name} 열기", "No databases available.": "사용 가능한 데이터베이스가 없습니다.", "Search operator": "검색 연산자", "Search across table data…": "테이블 데이터 검색…", "Search table data": "테이블 데이터 검색", "Search": "검색", "Search…": "검색…", "Search table": "검색 테이블", "All columns": "모든 열", "Column": "칼럼", "Operator": "운영자", "Advanced": "고급", "Advanced table filters": "고급 표 필터", "Export selected rows": "선택한 행 내보내기", "Selected rows": "선택한 행", "Save changes": "변경사항 저장", "Click to edit value (Shift+click opens full edit form)": "값을 편집하려면 클릭하세요(Shift+클릭하면 전체 편집 양식이 열립니다).", "Save": "저장", "Cancel": "취소", "Cancel editing this cell": "이 셀 편집 취소", "No rows in this table.": "이 테이블에는 행이 없습니다.", "Value": "가치", "InnoDB (MySQL default)": "InnoDB(MySQL 기본값)", "InnoDB is selected by default (MySQL-compatible storage engine). A_I selects the auto-increment column. Add at least one column before saving.": "기본적으로 InnoDB가 선택되어 있습니다(MySQL 호환 스토리지 엔진). A_I는 자동 증가 열을 선택합니다. 저장하기 전에 열을 하나 이상 추가하세요.", "Add at least one column name before saving the table.": "테이블을 저장하기 전에 열 이름을 하나 이상 추가하세요.", "Enter SQL command…": "SQL 명령을 입력하세요…", "SQL command": "SQL 명령", "Expand full query": "전체 쿼리 펼치기", "Collapse query": "쿼리 접기", "Tables": "테이블", "New view": "새로운 보기", "New procedure": "새로운 절차", "New function": "새로운 기능", "New event": "새로운 이벤트", "Edit": "편집", "Clone": "클론", "Delete": "삭제", "Toggle sidebar": "사이드바 전환", "Adminer theme": "관리자 테마", "Adminer is free and developed by {author}. A donation helps support its development. {donate}": "관리자는 무료이며 {author}에 의해 개발되었습니다. 기부는 개발을 지원하는 데 도움이 됩니다. {donate}" };
  const rawTranslations = {
    id,
    ms,
    bs,
    ca,
    cs,
    da,
    de,
    et,
    es,
    fr,
    gl,
    hr,
    it,
    lv,
    lt,
    ro,
    hu,
    nl,
    no,
    uz,
    pl,
    pt,
    "pt-br": { "Select": "Selecione", "Account": "Conta", "System": "Sistema", "Light": "Luz", "Dark": "Escuro", "Language": "Idioma", "Theme": "Tema", "Donate": "Doe", "Log out": "Sair", "Query": "Consulta", "New ...": "Novo ...", "New table": "Nova tabela", "New query": "Nova consulta", "Import": "Importar", "Export": "Exportar", "No tables in this database.": "Não há tabelas neste banco de dados.", "No matching tables.": "Nenhuma tabela correspondente.", "Search databases": "Pesquisar bancos de dados", "Search tables": "Pesquisar tabelas", "Database navigation": "Navegação no banco de dados", "More actions": "Mais ações", "Actions": "Ações", "Create database": "Criar banco de dados", "Open database {name}": "Banco de dados aberto {name}", "No matching databases.": "Nenhum banco de dados correspondente.", "Databases ({count})": "Bancos de dados ({count})", "Tables ({count})": "Tabelas ({count})", "Logins": "Logins", "Loading rows…": "Carregando linhas…", "No rows": "Nenhuma linha", "Showing {start}–{end} of {total} rows": "Mostrando {start}–{end} de {total} linhas", "Rows per page": "Linhas por página", "Previous page": "Página anterior", "Next page": "Próxima página", "Table structure sections": "Seções de estrutura de tabela", "Table": "Mesa", "Action": "Ação", "Database": "Banco de dados", "Search actions and tables…": "Pesquisar ações e tabelas…", "Database:": "Banco de dados:", "Select database": "Selecione banco de dados", "Browse {name}": "Navegar {name}", "Browse table {name}": "Navegar na tabela {name}", "Edit table {name}": "Editar tabela {name}", "New Row": "Nova linha", "Insert a new row": "Inserir uma nova linha", "Indexes": "Índices", "Foreign keys": "Chaves estrangeiras", "Checks": "Cheques", "Triggers": "Gatilhos", "No secondary indexes defined.": "Nenhum índice secundário definido.", "No foreign keys defined.": "Nenhuma chave estrangeira definida.", "No checks defined.": "Nenhuma verificação definida.", "No triggers defined.": "Nenhum gatilho definido.", "Manage indexes": "Gerenciar índices", "Add foreign key": "Adicionar chave estrangeira", "Add check": "Adicionar cheque", "Add trigger": "Adicionar gatilho", "Columns": "Colunas", "Sort": "Classificar", "No entries.": "Nenhuma entrada.", "Row count": "Contagem de linhas", "rows": "linhas", "row": "linha", "{count} rows": "{count} linhas", "{count} row": "{count} linha", "Tables per page": "Tabelas por página", "Databases per page": "Bancos de dados por página", "tables": "tabelas", "databases": "bancos de dados", "Showing {start}–{end} of {total} {unit}": "Mostrando {start}–{end} de {total} {unit}", "Page {number}": "Página {number}", "View": "Ver", "No tables or views in this database.": "Nenhuma tabela ou visualização neste banco de dados.", "Select {name}": "Selecione {name}", "Select all tables": "Selecione todas as tabelas", "Table name": "Nome da tabela", "Database schema for {name}": "Esquema de banco de dados para {name}", "Schema": "Esquema", "Open {name}": "Abra {name}", "No databases available.": "Nenhum banco de dados disponível.", "Search operator": "Operador de pesquisa", "Search across table data…": "Pesquisar nos dados da tabela…", "Search table data": "Pesquisar dados da tabela", "Search": "Pesquisar", "Search…": "Pesquisar…", "Search table": "Tabela de pesquisa", "All columns": "Todas as colunas", "Column": "Coluna", "Operator": "Operador", "Advanced": "Avançado", "Advanced table filters": "Filtros de tabela avançados", "Export selected rows": "Exportar linhas selecionadas", "Selected rows": "Linhas selecionadas", "Save changes": "Salvar alterações", "Click to edit value (Shift+click opens full edit form)": "Clique para editar o valor (Shift+clique abre o formulário de edição completo)", "Save": "Salvar", "Cancel": "Cancelar", "Cancel editing this cell": "Cancelar a edição desta célula", "No rows in this table.": "Não há linhas nesta tabela.", "Value": "Valor", "InnoDB (MySQL default)": "InnoDB (padrão MySQL)", "InnoDB is selected by default (MySQL-compatible storage engine). A_I selects the auto-increment column. Add at least one column before saving.": "InnoDB é selecionado por padrão (mecanismo de armazenamento compatível com MySQL). A_I seleciona a coluna de incremento automático. Adicione pelo menos uma coluna antes de salvar.", "Add at least one column name before saving the table.": "Adicione pelo menos um nome de coluna antes de salvar a tabela.", "Enter SQL command…": "Digite o comando SQL…", "SQL command": "Comando SQL", "Expand full query": "Expandir consulta completa", "Collapse query": "Recolher consulta", "Tables": "Tabelas", "New view": "Nova visualização", "New procedure": "Novo procedimento", "New function": "Nova função", "New event": "Novo evento", "Edit": "Editar", "Clone": "Clonar", "Delete": "Excluir", "Toggle sidebar": "Alternar barra lateral", "Adminer theme": "Tema do administrador", "Adminer is free and developed by {author}. A donation helps support its development. {donate}": "Adminer é gratuito e desenvolvido por {author}. Uma doação ajuda a apoiar o seu desenvolvimento. {donate}" },
    sk,
    sl,
    fi,
    sv,
    vi,
    tr,
    bg,
    el,
    ru,
    sr,
    uk,
    he,
    ar,
    fa,
    hi,
    bn,
    ta,
    th,
    ka,
    ja,
    zh,
    "zh-tw": { "Select": "選擇", "Account": "帳戶", "System": "系統", "Light": "光", "Dark": "黑暗", "Language": "語言", "Theme": "主題", "Donate": "捐贈", "Log out": "退出", "Query": "查詢", "New ...": "新...", "New table": "新表", "New query": "新查詢", "Import": "進口", "Export": "出口", "No tables in this database.": "該資料庫中沒有表。", "No matching tables.": "沒有符合的表。", "Search databases": "搜尋資料庫", "Search tables": "搜尋表", "Database navigation": "資料庫導航", "More actions": "更多行動", "Actions": "行動", "Create database": "建立資料庫", "Open database {name}": "開啟資料庫{name}", "No matching databases.": "沒有匹配的資料庫。", "Databases ({count})": "資料庫 ({count})", "Tables ({count})": "表 ({count})", "Logins": "登入", "Loading rows…": "正在加載行...", "No rows": "沒有行", "Showing {start}–{end} of {total} rows": "顯示 {start}–{end} 行，共 {total} 行", "Rows per page": "每頁行數", "Previous page": "上一頁", "Next page": "下一頁", "Table structure sections": "表結構部分", "Table": "表", "Action": "行動", "Database": "資料庫", "Search actions and tables…": "搜尋操作和表格...", "Database:": "資料庫：", "Select database": "選擇資料庫", "Browse {name}": "瀏覽{name}", "Browse table {name}": "瀏覽表{name}", "Edit table {name}": "編輯表 {name}", "New Row": "新行", "Insert a new row": "插入新行", "Indexes": "索引", "Foreign keys": "外鍵", "Checks": "支票", "Triggers": "觸發器", "No secondary indexes defined.": "未定義二級索引。", "No foreign keys defined.": "沒有定義外鍵。", "No checks defined.": "沒有定義檢查。", "No triggers defined.": "沒有定義觸發器。", "Manage indexes": "管理索引", "Add foreign key": "新增外鍵", "Add check": "新增支票", "Add trigger": "新增觸發器", "Columns": "專欄", "Sort": "排序", "No entries.": "沒有條目。", "Row count": "行數", "rows": "列", "row": "列", "{count} rows": "{count} 行", "{count} row": "{count} 行", "Tables per page": "每頁表格數", "Databases per page": "每頁資料庫數", "tables": "桌子", "databases": "資料庫", "Showing {start}–{end} of {total} {unit}": "顯示 {total} {unit} 的 {start}–{end}", "Page {number}": "頁 {number}", "View": "查看", "No tables or views in this database.": "此資料庫中沒有表或視圖。", "Select {name}": "選擇{name}", "Select all tables": "選擇所有表", "Table name": "表名", "Database schema for {name}": "{name} 的資料庫架構", "Schema": "模式", "Open {name}": "打開{name}", "No databases available.": "沒有可用的資料庫。", "Search operator": "搜尋運算符", "Search across table data…": "跨表格資料搜尋...", "Search table data": "搜尋表數據", "Search": "搜尋", "Search…": "搜尋...", "Search table": "搜尋表", "All columns": "所有欄目", "Column": "專欄", "Operator": "操作員", "Advanced": "進階", "Advanced table filters": "進階表格篩選器", "Export selected rows": "匯出選定的行", "Selected rows": "選定的行", "Save changes": "儲存變更", "Click to edit value (Shift+click opens full edit form)": "點擊以編輯值（Shift+點擊開啟完整的編輯表單）", "Save": "儲存", "Cancel": "取消", "Cancel editing this cell": "取消編輯該儲存格", "No rows in this table.": "該表中沒有行。", "Value": "價值", "InnoDB (MySQL default)": "InnoDB（MySQL 預設）", "InnoDB is selected by default (MySQL-compatible storage engine). A_I selects the auto-increment column. Add at least one column before saving.": "預設選擇InnoDB（相容於MySQL的儲存引擎）。 A_I 選擇自動增量列。儲存前至少新增一列。", "Add at least one column name before saving the table.": "儲存表格之前至少新增一個列名。", "Enter SQL command…": "輸入SQL指令...", "SQL command": "SQL指令", "Expand full query": "展開完整查詢", "Collapse query": "折疊查詢", "Tables": "表格", "New view": "新觀點", "New procedure": "新程式", "New function": "新功能", "New event": "新活動", "Edit": "編輯", "Clone": "複製", "Delete": "刪除", "Toggle sidebar": "切換側邊欄", "Adminer theme": "管理員主題", "Adminer is free and developed by {author}. A donation helps support its development. {donate}": "Adminer 是免費的，由 {author} 開發。捐款有助於支持其發展。 {donate}" },
    ko
  };
  const translations = rawTranslations;
  const FALLBACK_LOCALE = "en";
  let activeLocale = FALLBACK_LOCALE;
  let overrides = {};
  function normalizeLocale(value) {
    return value.trim().toLowerCase().replace(/_/g, "-");
  }
  function initI18n() {
    const config = typeof window === "undefined" ? void 0 : window.AdminerThemeConfig;
    overrides = config?.translations || {};
    const docLang = typeof document === "undefined" ? "" : normalizeLocale(document.documentElement.lang || "");
    const navLang = typeof navigator === "undefined" ? "" : normalizeLocale(navigator.language || "");
    const candidates = [
      docLang,
      navLang,
      docLang.split("-")[0],
      navLang.split("-")[0]
    ].filter(Boolean);
    activeLocale = candidates.find((code) => code in translations) || FALLBACK_LOCALE;
  }
  function t(key, params) {
    let text = overrides[key] ?? translations[activeLocale]?.[key] ?? key;
    if (params) {
      text = text.replace(/\{(\w+)\}/g, (match, name) => {
        const value = params[name];
        return value === void 0 ? match : String(value);
      });
    }
    return text;
  }
  var _tmpl$$3 = /* @__PURE__ */ template(`<span class=user-avatar aria-hidden=true>`);
  function Avatar(props) {
    const initial = () => (props.name.trim().slice(0, 1) || "?").toUpperCase();
    return (() => {
      var _el$ = _tmpl$$3();
      insert(_el$, initial);
      return _el$;
    })();
  }
  var _tmpl$$2 = /* @__PURE__ */ template(`<svg viewBox="0 0 480 480"aria-hidden=true><ellipse cx=240 cy=130 rx=170 ry=70 fill="var(--logo-light, #60a5fa)"></ellipse><path d="M70 130v110c0 39 76 70 170 70s170-31 170-70V130c0 39-76 70-170 70S70 169 70 130z"fill="var(--logo-dark, #3b82f6)"></path><path d="M70 240v110c0 39 76 70 170 70s170-31 170-70V240c0 39-76 70-170 70S70 279 70 240z"fill="var(--logo-light, #60a5fa)">`), _tmpl$2$2 = /* @__PURE__ */ template(`<img alt aria-hidden=true>`);
  function DefaultMark() {
    return _tmpl$$2();
  }
  function BrandMark(props) {
    const brand = themeBrand();
    return createComponent(Show, {
      get when() {
        return brand.logo;
      },
      get fallback() {
        return createComponent(DefaultMark, {});
      },
      get children() {
        var _el$2 = _tmpl$2$2();
        setAttribute(_el$2, "draggable", false);
        createRenderEffect((_p$) => {
          var _v$ = props.class || "brand-logo", _v$2 = brand.logo;
          _v$ !== _p$.e && className(_el$2, _p$.e = _v$);
          _v$2 !== _p$.t && setAttribute(_el$2, "src", _p$.t = _v$2);
          return _p$;
        }, {
          e: void 0,
          t: void 0
        });
        return _el$2;
      }
    });
  }
  var _tmpl$$1 = /* @__PURE__ */ template(`<button><span>`);
  function Button(props) {
    const [local, rest] = splitProps(props, ["variant", "size", "loading", "icon", "class", "disabled", "children"]);
    const classes = () => ["btn", `btn-${local.variant ?? "secondary"}`, local.size === "sm" ? "btn-sm" : "", local.class ?? ""].filter(Boolean).join(" ");
    return (() => {
      var _el$ = _tmpl$$1(), _el$2 = _el$.firstChild;
      spread(_el$, mergeProps(rest, {
        get ["class"]() {
          return classes();
        },
        get disabled() {
          return local.disabled || local.loading;
        }
      }), false);
      insert(_el$2, () => local.icon, null);
      insert(_el$2, () => local.children, null);
      createRenderEffect(() => className(_el$2, `btn-content${local.loading ? " btn-loading" : ""}`));
      return _el$;
    })();
  }
  var _tmpl$2$1 = /* @__PURE__ */ template(`<div class=tab-bar role=tablist>`), _tmpl$3$1 = /* @__PURE__ */ template(`<span class=tab-badge>`), _tmpl$4$1 = /* @__PURE__ */ template(`<button type=button role=tab>`);
  function TabBar(props) {
    return (() => {
      var _el$2 = _tmpl$2$1();
      insert(_el$2, createComponent(For, {
        get each() {
          return props.tabs;
        },
        children: (tab) => (() => {
          var _el$3 = _tmpl$4$1();
          _el$3.$$click = () => props.onSelect(tab.id);
          insert(_el$3, () => tab.icon, null);
          insert(_el$3, () => tab.label, null);
          insert(_el$3, createComponent(Show, {
            get when() {
              return tab.badge !== void 0;
            },
            get children() {
              var _el$4 = _tmpl$3$1();
              insert(_el$4, () => tab.badge);
              return _el$4;
            }
          }), null);
          createRenderEffect((_p$) => {
            var _v$ = props.active === tab.id, _v$2 = `tab${props.active === tab.id ? " tab-active" : ""}`;
            _v$ !== _p$.e && setAttribute(_el$3, "aria-selected", _p$.e = _v$);
            _v$2 !== _p$.t && className(_el$3, _p$.t = _v$2);
            return _p$;
          }, {
            e: void 0,
            t: void 0
          });
          return _el$3;
        })()
      }));
      return _el$2;
    })();
  }
  delegateEvents(["click"]);
  let liveRegion = null;
  let announceTimer = null;
  function ensureLiveRegion() {
    if (liveRegion?.isConnected) return liveRegion;
    let region = document.getElementById("at-live-region");
    if (!region) {
      region = document.createElement("div");
      region.id = "at-live-region";
      region.className = "at-sr-only";
      region.setAttribute("role", "status");
      region.setAttribute("aria-live", "polite");
      region.setAttribute("aria-atomic", "true");
      document.body.appendChild(region);
    }
    liveRegion = region;
    return region;
  }
  function announce(message) {
    if (!message || typeof document === "undefined") return;
    const region = ensureLiveRegion();
    if (announceTimer) clearTimeout(announceTimer);
    region.textContent = "";
    announceTimer = setTimeout(() => {
      region.textContent = message;
      announceTimer = null;
    }, 30);
  }
  async function copyText(value) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
        return true;
      }
    } catch {
    }
    try {
      const textarea = document.createElement("textarea");
      textarea.value = value;
      textarea.setAttribute("readonly", "true");
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      const ok = document.execCommand("copy");
      textarea.remove();
      return ok;
    } catch {
      return false;
    }
  }
  var _tmpl$ = /* @__PURE__ */ template(`<svg viewBox="0 0 16 16"fill=none aria-hidden=true><rect x=2 y=2.5 width=12 height=11 rx=2 stroke=currentColor stroke-width=1.6></rect><path d="M6 2.5v11"stroke=currentColor stroke-width=1.6>`), _tmpl$2 = /* @__PURE__ */ template(`<svg viewBox="0 0 16 16"fill=none aria-hidden=true><path d="m4 6 4 4 4-4"stroke=currentColor stroke-width=1.7 stroke-linecap=round stroke-linejoin=round>`), _tmpl$3 = /* @__PURE__ */ template(`<svg viewBox="0 0 16 16"fill=none aria-hidden=true><circle cx=7 cy=7 r=4.2 stroke=currentColor stroke-width=1.6></circle><path d="m10.2 10.2 3.3 3.3"stroke=currentColor stroke-width=1.6 stroke-linecap=round>`), _tmpl$4 = /* @__PURE__ */ template(`<svg class=at-menu-icon viewBox="0 0 16 16"fill=none aria-hidden=true><rect x=1.8 y=2.5 width=12.4 height=8.8 rx=1.5 stroke=currentColor stroke-width=1.6></rect><path d="M5.5 14h5M8 11.3V14"stroke=currentColor stroke-width=1.6 stroke-linecap=round>`), _tmpl$5 = /* @__PURE__ */ template(`<svg class=at-menu-icon viewBox="0 0 16 16"fill=none aria-hidden=true><circle cx=8 cy=8 r=2.8 stroke=currentColor stroke-width=1.6></circle><path d="M8 1.5v1.4M8 13.1v1.4M1.5 8h1.4M13.1 8h1.4M3.4 3.4l1 1M11.6 11.6l1 1M12.6 3.4l-1 1M4.4 11.6l-1 1"stroke=currentColor stroke-width=1.6 stroke-linecap=round>`), _tmpl$6 = /* @__PURE__ */ template(`<svg class=at-menu-icon viewBox="0 0 16 16"fill=none aria-hidden=true><path d="M13.2 9.9A5.6 5.6 0 0 1 6.1 2.8a5.7 5.7 0 1 0 7.1 7.1z"stroke=currentColor stroke-width=1.6 stroke-linejoin=round>`), _tmpl$7 = /* @__PURE__ */ template(`<svg class=at-menu-icon viewBox="0 0 16 16"fill=none aria-hidden=true><path d="M6 2.5H3.2v11H6M9 5l3 3-3 3M12 8H6"stroke=currentColor stroke-width=1.6 stroke-linecap=round stroke-linejoin=round>`), _tmpl$8 = /* @__PURE__ */ template(`<svg class=at-menu-icon viewBox="0 0 16 16"fill=none aria-hidden=true><circle cx=8 cy=8 r=6 stroke=currentColor stroke-width=1.6></circle><path d="M2 8h12M8 2c2 1.8 3 3.8 3 6s-1 4.2-3 6c-2-1.8-3-3.8-3-6s1-4.2 3-6z"stroke=currentColor stroke-width=1.6>`), _tmpl$9 = /* @__PURE__ */ template(`<div class="header-menu at-dropdown-menu"role=listbox>`), _tmpl$0 = /* @__PURE__ */ template(`<div><button type=button class="input at-dropdown-button"aria-haspopup=listbox><span class=at-dropdown-value></span><span class=at-dropdown-chevron>`), _tmpl$1 = /* @__PURE__ */ template(`<div class="user-menu-role-label at-dropdown-group">`), _tmpl$10 = /* @__PURE__ */ template(`<button type=button tabindex=-1 role=option>`), _tmpl$11 = /* @__PURE__ */ template(`<a href=https://www.vrana.cz/ target=_blank rel="noreferrer noopener">Jakub Vrana`), _tmpl$12 = /* @__PURE__ */ template(`<a target=_blank rel="noreferrer noopener">`), _tmpl$13 = /* @__PURE__ */ template(`<span class=user-menu-version>Adminer `), _tmpl$14 = /* @__PURE__ */ template(`<div class=user-menu-divider aria-hidden=true>`), _tmpl$15 = /* @__PURE__ */ template(`<p class=user-menu-note>`), _tmpl$16 = /* @__PURE__ */ template(`<button type=button class=user-menu-logout role=menuitem><span>`), _tmpl$17 = /* @__PURE__ */ template(`<div class="header-menu user-menu-panel"role=menu><div class="at-dropdown-row at-theme-row"><span class=user-menu-role-label></span><div class=at-theme-options role=group>`), _tmpl$18 = /* @__PURE__ */ template(`<div class="user-menu at-user-menu"><button type=button class=user-menu-trigger aria-haspopup=menu><span class=user-menu-copy><span class=user-menu-name></span></span><span class=user-menu-chevron>`), _tmpl$19 = /* @__PURE__ */ template(`<div class=at-dropdown-row><span class="user-menu-role-label at-menu-label">`), _tmpl$20 = /* @__PURE__ */ template(`<button type=button><span>`), _tmpl$21 = /* @__PURE__ */ template(`<div class="at-new-menu-list at-create-menu-list"role=menu>`), _tmpl$22 = /* @__PURE__ */ template(`<div class="at-new-menu at-breadcrumb-create-menu"><button type=button class="at-breadcrumb-action at-breadcrumb-create-button"aria-haspopup=menu><span class=at-breadcrumb-action-glyph aria-hidden=true>+</span><span class=at-breadcrumb-action-label></span><span class=at-breadcrumb-action-arrow aria-hidden=true>`), _tmpl$23 = /* @__PURE__ */ template(`<div class=at-breadcrumb-database-actions>`), _tmpl$24 = /* @__PURE__ */ template(`<a class="at-breadcrumb-action at-breadcrumb-query"><span class=at-query-glyph aria-hidden=true>&gt;_`), _tmpl$25 = /* @__PURE__ */ template(`<a class="at-breadcrumb-action at-breadcrumb-create-button"><span class=at-breadcrumb-action-glyph aria-hidden=true>+</span><span class=at-breadcrumb-action-label>`), _tmpl$26 = /* @__PURE__ */ template(`<a>`), _tmpl$27 = /* @__PURE__ */ template(`<span class=at-sidebar-search-icon aria-hidden=true>`), _tmpl$28 = /* @__PURE__ */ template(`<input type=search>`), _tmpl$29 = /* @__PURE__ */ template(`<span class=at-new-ellipsis aria-hidden=true>⋮`), _tmpl$30 = /* @__PURE__ */ template(`<div class=at-new-menu-list role=menu>`), _tmpl$31 = /* @__PURE__ */ template(`<div class=at-new-menu>`), _tmpl$32 = /* @__PURE__ */ template(`<div class=at-sidebar-empty>`), _tmpl$33 = /* @__PURE__ */ template(`<div class="at-sidebar-section at-sidebar-databases"><div class=at-sidebar-section-heading><span></span><div class=at-sidebar-section-actions></div></div><div class=at-sidebar-section-body><ul class="at-sidebar-list at-sidebar-database-list">`), _tmpl$34 = /* @__PURE__ */ template(`<div class=at-sidebar-section><div class=at-sidebar-section-heading><span></span></div><div class=at-sidebar-section-body><div>`), _tmpl$35 = /* @__PURE__ */ template(`<div class="at-sidebar-section at-sidebar-logins"><button type=button class=at-sidebar-section-toggle><span></span></button><div class=at-sidebar-section-body>`), _tmpl$36 = /* @__PURE__ */ template(`<aside id=at-sidebar class=at-sidebar><div class=at-sidebar-tools><div class=at-sidebar-search>`), _tmpl$37 = /* @__PURE__ */ template(`<a class="at-sidebar-section-action at-sidebar-database-add"><span aria-hidden=true>+`), _tmpl$38 = /* @__PURE__ */ template(`<li><a class="at-table-link at-database-link at-database-open">`), _tmpl$39 = /* @__PURE__ */ template(`<span aria-hidden=true>‹`), _tmpl$40 = /* @__PURE__ */ template(`<span aria-hidden=true>›`), _tmpl$41 = /* @__PURE__ */ template(`<div class=at-data-pagination><span class=at-pagination-info></span><div class=at-pagination-controls><label class=at-page-size><select><option value=10>10</option><option value=25>25</option><option value=50>50</option><option value=100>100</option></select></label><form class=at-page-jump><input type=number inputmode=numeric min=1></form><span class=at-page-nav><span class=at-page-numbers>`), _tmpl$42 = /* @__PURE__ */ template(`<span class=at-page-ellipsis>…`), _tmpl$43 = /* @__PURE__ */ template(`<div class=at-section-tabs-host role=tablist>`), _tmpl$44 = /* @__PURE__ */ template(`<div class=at-global-search-host>`), _tmpl$45 = /* @__PURE__ */ template(`<header class=at-adminer-header><div class=at-header-inner><div class=at-header-left><span class="header-brand at-brand"><span class=brand-mark></span></span></div><div class=at-header-right>`), _tmpl$46 = /* @__PURE__ */ template(`<div class=at-db-picker><span class=at-db-label>`), _tmpl$47 = /* @__PURE__ */ template(`<div class="login-screen at-login-shell"><div class=at-login-panel><div class=login-brand><span class="brand-mark login-brand-mark"></span><div><h1></h1><p></p></div></div><div class=at-login-content>`), _tmpl$48 = /* @__PURE__ */ template(`<div class=at-adminer><div class=at-adminer-body><div class=at-sidebar-backdrop></div><main class=at-adminer-main><div class=at-pagebar></div><div class=at-content-slot></div></main></div><div class=at-native-forms hidden>`);
  function SidebarIcon() {
    return _tmpl$();
  }
  function ChevronIcon() {
    return _tmpl$2();
  }
  function SearchIcon() {
    return _tmpl$3();
  }
  function MonitorIcon() {
    return _tmpl$4();
  }
  function SunIcon() {
    return _tmpl$5();
  }
  function MoonIcon() {
    return _tmpl$6();
  }
  function LogoutIcon() {
    return _tmpl$7();
  }
  function LanguageIcon() {
    return _tmpl$8();
  }
  function readOptions(select, skipEmpty = false) {
    const result = [];
    for (const child of Array.from(select.children)) {
      if (child instanceof HTMLOptGroupElement) {
        for (const option of Array.from(child.children)) {
          if (!(option instanceof HTMLOptionElement)) continue;
          if (skipEmpty && option.value === "") continue;
          result.push({
            value: option.value,
            label: (option.textContent || "").trim() || option.value,
            group: child.label
          });
        }
      } else if (child instanceof HTMLOptionElement) {
        if (skipEmpty && child.value === "") continue;
        result.push({
          value: child.value,
          label: (child.textContent || "").trim() || child.value
        });
      }
    }
    return result;
  }
  let dropdownSeq = 0;
  function Dropdown(props) {
    const uid = `at-dropdown-${++dropdownSeq}`;
    const [open, setOpen] = createSignal(false);
    const [activeIndex, setActiveIndex] = createSignal(-1);
    let wrap;
    let trigger;
    const selectedIndex = () => props.options.findIndex((option) => option.value === props.value);
    const optionId = (index) => `${uid}-option-${index}`;
    const openMenu = (preferredIndex) => {
      if (!props.options.length) {
        setOpen(true);
        setActiveIndex(-1);
        return;
      }
      const initial = preferredIndex ?? selectedIndex();
      const next = initial >= 0 && initial < props.options.length ? initial : 0;
      setActiveIndex(next);
      setOpen(true);
    };
    const closeMenu = (focusTrigger = false) => {
      setOpen(false);
      setActiveIndex(-1);
      if (focusTrigger) trigger?.focus();
    };
    const chooseIndex = (index) => {
      const option = props.options[index];
      if (!option) return;
      setOpen(false);
      setActiveIndex(-1);
      trigger?.focus();
      if (option.value !== props.value) props.onChange(option.value);
    };
    const moveActive = (delta) => {
      const count = props.options.length;
      if (!count) return;
      if (!open()) {
        openMenu(delta < 0 ? count - 1 : 0);
        setActiveIndex(delta < 0 ? count - 1 : 0);
        return;
      }
      const current = activeIndex();
      const next = current < 0 ? delta < 0 ? count - 1 : 0 : (current + delta + count) % count;
      setActiveIndex(next);
    };
    const handleKeyDown = (event) => {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        moveActive(1);
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        moveActive(-1);
      } else if (event.key === "Home" && open()) {
        event.preventDefault();
        if (props.options.length) setActiveIndex(0);
      } else if (event.key === "End" && open()) {
        event.preventDefault();
        if (props.options.length) setActiveIndex(props.options.length - 1);
      } else if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        if (open() && activeIndex() >= 0) chooseIndex(activeIndex());
        else openMenu();
      } else if (event.key === "Escape") {
        if (open()) {
          event.preventDefault();
          event.stopPropagation();
          closeMenu(true);
        }
      } else if (event.key === "Tab" && open()) {
        closeMenu();
      }
    };
    onMount(() => {
      trigger?.addEventListener("keydown", handleKeyDown);
      const onDocClick = (event) => {
        if (!wrap.contains(event.target)) closeMenu();
      };
      const onKey = (event) => {
        if (event.key === "Escape" && open()) closeMenu();
      };
      document.addEventListener("click", onDocClick);
      document.addEventListener("keydown", onKey);
      onCleanup(() => {
        trigger?.removeEventListener("keydown", handleKeyDown);
        document.removeEventListener("click", onDocClick);
        document.removeEventListener("keydown", onKey);
      });
    });
    const currentLabel = () => {
      const found = props.options.find((option) => option.value === props.value);
      return found ? found.label : props.placeholder || t("Select");
    };
    let lastGroup = "";
    return (() => {
      var _el$9 = _tmpl$0(), _el$0 = _el$9.firstChild, _el$1 = _el$0.firstChild, _el$10 = _el$1.nextSibling;
      var _ref$ = wrap;
      typeof _ref$ === "function" ? use(_ref$, _el$9) : wrap = _el$9;
      _el$0.$$click = (event) => {
        event.stopPropagation();
        if (open()) closeMenu();
        else openMenu();
      };
      var _ref$2 = trigger;
      typeof _ref$2 === "function" ? use(_ref$2, _el$0) : trigger = _el$0;
      setAttribute(_el$0, "id", `${uid}-trigger`);
      insert(_el$1, currentLabel);
      insert(_el$10, createComponent(ChevronIcon, {}));
      insert(_el$9, createComponent(Show, {
        get when() {
          return open();
        },
        get children() {
          var _el$11 = _tmpl$9();
          _el$11.$$click = (event) => event.stopPropagation();
          setAttribute(_el$11, "id", `${uid}-list`);
          setAttribute(_el$11, "aria-labelledby", `${uid}-trigger`);
          insert(_el$11, createComponent(For, {
            get each() {
              return props.options;
            },
            children: (option, index) => {
              const hasGroup = Boolean(option.group);
              const showGroup = hasGroup && option.group !== lastGroup;
              if (hasGroup && showGroup) lastGroup = option.group || "";
              if (!hasGroup) lastGroup = "";
              return [createComponent(Show, {
                when: showGroup,
                get children() {
                  var _el$12 = _tmpl$1();
                  insert(_el$12, () => option.group);
                  return _el$12;
                }
              }), (() => {
                var _el$13 = _tmpl$10();
                _el$13.$$click = (event) => {
                  event.stopPropagation();
                  chooseIndex(index());
                };
                _el$13.addEventListener("mouseenter", () => setActiveIndex(index()));
                insert(_el$13, () => option.label);
                createRenderEffect((_p$) => {
                  var _v$6 = optionId(index()), _v$7 = `menu-item at-dropdown-option${option.value === props.value ? " selected" : ""}${index() === activeIndex() ? " active" : ""}`, _v$8 = option.value === props.value ? "true" : "false";
                  _v$6 !== _p$.e && setAttribute(_el$13, "id", _p$.e = _v$6);
                  _v$7 !== _p$.t && className(_el$13, _p$.t = _v$7);
                  _v$8 !== _p$.a && setAttribute(_el$13, "aria-selected", _p$.a = _v$8);
                  return _p$;
                }, {
                  e: void 0,
                  t: void 0,
                  a: void 0
                });
                return _el$13;
              })()];
            }
          }));
          return _el$11;
        }
      }), null);
      createRenderEffect((_p$) => {
        var _v$ = `at-dropdown${props.class ? ` ${props.class}` : ""}${open() ? " open" : ""}`, _v$2 = open() ? "true" : "false", _v$3 = open() ? `${uid}-list` : void 0, _v$4 = open() && activeIndex() >= 0 ? optionId(activeIndex()) : void 0, _v$5 = props.ariaLabel;
        _v$ !== _p$.e && className(_el$9, _p$.e = _v$);
        _v$2 !== _p$.t && setAttribute(_el$0, "aria-expanded", _p$.t = _v$2);
        _v$3 !== _p$.a && setAttribute(_el$0, "aria-controls", _p$.a = _v$3);
        _v$4 !== _p$.o && setAttribute(_el$0, "aria-activedescendant", _p$.o = _v$4);
        _v$5 !== _p$.i && setAttribute(_el$0, "aria-label", _p$.i = _v$5);
        return _p$;
      }, {
        e: void 0,
        t: void 0,
        a: void 0,
        o: void 0,
        i: void 0
      });
      return _el$9;
    })();
  }
  function NativeSelectPicker(props) {
    const options = readOptions(props.select, props.skipEmpty);
    const [value, setValue] = createSignal(props.select.value);
    const choose = (next) => {
      if (next === value()) return;
      setValue(next);
      props.select.value = next;
      props.select.dispatchEvent(new Event("change", {
        bubbles: true
      }));
    };
    return createComponent(Dropdown, {
      options,
      get value() {
        return value();
      },
      get placeholder() {
        return props.placeholder;
      },
      get ariaLabel() {
        return props.label;
      },
      get ["class"]() {
        return props.class;
      },
      onChange: choose
    });
  }
  function UserMenu(props) {
    const [open, setOpen] = createSignal(false);
    let wrap;
    onMount(() => {
      const onDocClick = (event) => {
        if (!wrap.contains(event.target)) setOpen(false);
      };
      const onKey = (event) => {
        if (event.key === "Escape") setOpen(false);
      };
      document.addEventListener("click", onDocClick);
      document.addEventListener("keydown", onKey);
      onCleanup(() => {
        document.removeEventListener("click", onDocClick);
        document.removeEventListener("keydown", onKey);
      });
    });
    const username = () => props.model.username || t("Account");
    const themeOptions = () => [{
      value: "system",
      label: t("System")
    }, {
      value: "light",
      label: t("Light")
    }, {
      value: "dark",
      label: t("Dark")
    }];
    const donationNote = () => {
      const template2 = t("Adminer is free and developed by {author}. A donation helps support its development. {donate}");
      return template2.split(/(\{author\}|\{donate\})/g).map((part) => {
        if (part === "{author}") {
          return _tmpl$11();
        }
        if (part === "{donate}") {
          return (() => {
            var _el$15 = _tmpl$12();
            insert(_el$15, () => t("Donate"));
            createRenderEffect(() => setAttribute(_el$15, "href", props.model.donationHref));
            return _el$15;
          })();
        }
        return part;
      });
    };
    const logout = () => {
      const form = props.model.logoutForm;
      if (!form) return;
      const submit = form.querySelector('input[name="logout"]');
      setOpen(false);
      if (submit && typeof form.requestSubmit === "function") form.requestSubmit(submit);
      else if (submit) submit.click();
      else form.submit();
    };
    return (() => {
      var _el$16 = _tmpl$18(), _el$17 = _el$16.firstChild, _el$18 = _el$17.firstChild, _el$19 = _el$18.firstChild, _el$22 = _el$18.nextSibling;
      var _ref$3 = wrap;
      typeof _ref$3 === "function" ? use(_ref$3, _el$16) : wrap = _el$16;
      _el$17.$$click = (event) => {
        event.stopPropagation();
        setOpen(!open());
      };
      insert(_el$17, createComponent(Avatar, {
        get name() {
          return username();
        }
      }), _el$18);
      insert(_el$19, username);
      insert(_el$18, createComponent(Show, {
        get when() {
          return props.model.adminerVersion;
        },
        get children() {
          var _el$20 = _tmpl$13();
          _el$20.firstChild;
          insert(_el$20, () => props.model.adminerVersion, null);
          return _el$20;
        }
      }), null);
      insert(_el$22, createComponent(ChevronIcon, {}));
      insert(_el$16, createComponent(Show, {
        get when() {
          return open();
        },
        get children() {
          var _el$23 = _tmpl$17(), _el$24 = _el$23.firstChild, _el$25 = _el$24.firstChild, _el$26 = _el$25.nextSibling;
          _el$23.$$click = (event) => event.stopPropagation();
          insert(_el$23, createComponent(Show, {
            get when() {
              return props.model.langSelect;
            },
            children: (select) => (() => {
              var _el$32 = _tmpl$19(), _el$33 = _el$32.firstChild;
              insert(_el$33, createComponent(LanguageIcon, {}), null);
              insert(_el$33, () => t("Language"), null);
              insert(_el$32, createComponent(NativeSelectPicker, {
                get select() {
                  return select();
                },
                get label() {
                  return t("Language");
                },
                "class": "at-lang-picker"
              }), null);
              return _el$32;
            })()
          }), _el$24);
          insert(_el$25, () => t("Theme"));
          insert(_el$26, createComponent(For, {
            get each() {
              return themeOptions();
            },
            children: (option) => (() => {
              var _el$34 = _tmpl$20(), _el$35 = _el$34.firstChild;
              _el$34.$$click = (event) => {
                event.stopPropagation();
                setThemeMode(option.value);
              };
              insert(_el$34, (() => {
                var _c$ = memo(() => option.value === "system");
                return () => _c$() ? createComponent(MonitorIcon, {}) : memo(() => option.value === "light")() ? createComponent(SunIcon, {}) : createComponent(MoonIcon, {});
              })(), _el$35);
              insert(_el$35, () => option.label);
              createRenderEffect((_p$) => {
                var _v$9 = `at-theme-option${themeMode() === option.value ? " active" : ""}`, _v$0 = themeMode() === option.value ? "true" : "false";
                _v$9 !== _p$.e && className(_el$34, _p$.e = _v$9);
                _v$0 !== _p$.t && setAttribute(_el$34, "aria-pressed", _p$.t = _v$0);
                return _p$;
              }, {
                e: void 0,
                t: void 0
              });
              return _el$34;
            })()
          }));
          insert(_el$23, createComponent(Show, {
            get when() {
              return memo(() => !!props.model.donationHref)() && showDonationNote();
            },
            get children() {
              return [_tmpl$14(), (() => {
                var _el$28 = _tmpl$15();
                insert(_el$28, createComponent(For, {
                  get each() {
                    return donationNote();
                  },
                  children: (part) => part
                }));
                return _el$28;
              })()];
            }
          }), null);
          insert(_el$23, createComponent(Show, {
            get when() {
              return memo(() => !!props.model.logoutForm)() && showLogout();
            },
            get children() {
              return [_tmpl$14(), (() => {
                var _el$30 = _tmpl$16(), _el$31 = _el$30.firstChild;
                _el$30.$$click = logout;
                insert(_el$30, createComponent(LogoutIcon, {}), _el$31);
                insert(_el$31, () => t("Log out"));
                return _el$30;
              })()];
            }
          }), null);
          createRenderEffect(() => setAttribute(_el$26, "aria-label", t("Theme")));
          return _el$23;
        }
      }), null);
      createRenderEffect(() => setAttribute(_el$17, "aria-expanded", open() ? "true" : "false"));
      return _el$16;
    })();
  }
  function BreadcrumbActions(props) {
    const [createOpen, setCreateOpen] = createSignal(false);
    let createWrap;
    const queryAction = () => props.model.actions.find((action) => action.kind === "query") || null;
    const createActions = () => props.model.createActions;
    const singleCreateAction = () => createActions().length === 1 ? createActions()[0] : null;
    onMount(() => {
      const onDocClick = (event) => {
        const target = event.target;
        if (createWrap && !createWrap.contains(target)) setCreateOpen(false);
      };
      const onKey = (event) => {
        if (event.key === "Escape") setCreateOpen(false);
      };
      document.addEventListener("click", onDocClick);
      document.addEventListener("keydown", onKey);
      onCleanup(() => {
        document.removeEventListener("click", onDocClick);
        document.removeEventListener("keydown", onKey);
      });
    });
    return (() => {
      var _el$36 = _tmpl$23();
      insert(_el$36, createComponent(Show, {
        get when() {
          return queryAction();
        },
        children: (action) => (() => {
          var _el$43 = _tmpl$24();
          createRenderEffect((_p$) => {
            var _v$12 = action().href, _v$13 = t("Query"), _v$14 = t("Query");
            _v$12 !== _p$.e && setAttribute(_el$43, "href", _p$.e = _v$12);
            _v$13 !== _p$.t && setAttribute(_el$43, "title", _p$.t = _v$13);
            _v$14 !== _p$.a && setAttribute(_el$43, "aria-label", _p$.a = _v$14);
            return _p$;
          }, {
            e: void 0,
            t: void 0,
            a: void 0
          });
          return _el$43;
        })()
      }), null);
      insert(_el$36, createComponent(Show, {
        get when() {
          return singleCreateAction();
        },
        children: (action) => (() => {
          var _el$44 = _tmpl$25(), _el$45 = _el$44.firstChild, _el$46 = _el$45.nextSibling;
          insert(_el$46, () => t("New ..."));
          createRenderEffect((_p$) => {
            var _v$15 = action().href, _v$16 = action().label || t("New ..."), _v$17 = action().label || t("New ...");
            _v$15 !== _p$.e && setAttribute(_el$44, "href", _p$.e = _v$15);
            _v$16 !== _p$.t && setAttribute(_el$44, "title", _p$.t = _v$16);
            _v$17 !== _p$.a && setAttribute(_el$44, "aria-label", _p$.a = _v$17);
            return _p$;
          }, {
            e: void 0,
            t: void 0,
            a: void 0
          });
          return _el$44;
        })()
      }), null);
      insert(_el$36, createComponent(Show, {
        get when() {
          return createActions().length > 1;
        },
        get children() {
          var _el$37 = _tmpl$22(), _el$38 = _el$37.firstChild, _el$39 = _el$38.firstChild, _el$40 = _el$39.nextSibling, _el$41 = _el$40.nextSibling;
          var _ref$4 = createWrap;
          typeof _ref$4 === "function" ? use(_ref$4, _el$37) : createWrap = _el$37;
          _el$38.$$click = (event) => {
            event.preventDefault();
            event.stopPropagation();
            setCreateOpen(!createOpen());
          };
          insert(_el$40, () => t("New ..."));
          insert(_el$41, createComponent(ChevronIcon, {}));
          insert(_el$37, createComponent(Show, {
            get when() {
              return createOpen();
            },
            get children() {
              var _el$42 = _tmpl$21();
              insert(_el$42, createComponent(For, {
                get each() {
                  return createActions();
                },
                children: (action) => (() => {
                  var _el$47 = _tmpl$26();
                  _el$47.$$click = () => setCreateOpen(false);
                  insert(_el$47, () => action.label);
                  createRenderEffect((_p$) => {
                    var _v$18 = `at-action-link at-action-${action.kind}`, _v$19 = action.href;
                    _v$18 !== _p$.e && className(_el$47, _p$.e = _v$18);
                    _v$19 !== _p$.t && setAttribute(_el$47, "href", _p$.t = _v$19);
                    return _p$;
                  }, {
                    e: void 0,
                    t: void 0
                  });
                  return _el$47;
                })()
              }));
              return _el$42;
            }
          }), null);
          createRenderEffect((_p$) => {
            var _v$1 = createOpen() ? "true" : "false", _v$10 = t("New ..."), _v$11 = t("New ...");
            _v$1 !== _p$.e && setAttribute(_el$38, "aria-expanded", _p$.e = _v$1);
            _v$10 !== _p$.t && setAttribute(_el$38, "aria-label", _p$.t = _v$10);
            _v$11 !== _p$.a && setAttribute(_el$38, "title", _p$.a = _v$11);
            return _p$;
          }, {
            e: void 0,
            t: void 0,
            a: void 0
          });
          return _el$37;
        }
      }), null);
      return _el$36;
    })();
  }
  function Sidebar(props) {
    const [query, setQuery] = createSignal("");
    const [shown, setShown] = createSignal(props.model.tableCount);
    const [loginsCollapsed, setLoginsCollapsed] = createSignal(false);
    const [actionsOpen, setActionsOpen] = createSignal(false);
    let actionsWrap;
    let tablesHost;
    let loginsHost;
    const createDatabaseAction = () => showCreateDatabase() ? props.model.databaseCreate : null;
    const moreActions = () => props.model.actions.filter((action) => action.kind !== "create" && action.kind !== "query");
    const hasSearchableNav = () => Boolean(props.model.tables || props.model.databases || props.model.logins);
    onMount(() => {
      if (props.model.tables) {
        tablesHost.appendChild(props.model.tables);
        props.model.tables.hidden = props.model.tableCount === 0;
      }
      if (props.model.logins) loginsHost.appendChild(props.model.logins);
      const onDocClick = (event) => {
        const target = event.target;
        if (!actionsWrap.contains(target)) setActionsOpen(false);
      };
      const onKey = (event) => {
        if (event.key === "Escape") setActionsOpen(false);
      };
      document.addEventListener("click", onDocClick);
      document.addEventListener("keydown", onKey);
      onCleanup(() => {
        document.removeEventListener("click", onDocClick);
        document.removeEventListener("keydown", onKey);
      });
    });
    const filterTables = (value) => {
      setQuery(value);
      if (!props.model.tables) {
        setShown(0);
        return;
      }
      const needle = value.trim().toLowerCase();
      let count = 0;
      for (const item of Array.from(props.model.tables.querySelectorAll("li"))) {
        const match = !needle || (item.textContent || "").toLowerCase().includes(needle);
        item.hidden = !match;
        if (match) count++;
      }
      setShown(count);
      if (needle) announce(t("{count} tables match the search", {
        count
      }));
    };
    const emptyText = () => {
      if (props.model.tableCount === 0) return t("No tables in this database.");
      if (shown() === 0) return t("No matching tables.");
      return "";
    };
    const visibleDatabases = () => {
      const list = props.model.databases || [];
      const needle = query().trim().toLowerCase();
      if (!needle) return list;
      return list.filter((db) => db.name.toLowerCase().includes(needle));
    };
    const searchLabel = () => props.model.databases ? t("Search databases") : t("Search tables");
    const renderAction = (action) => (() => {
      var _el$48 = _tmpl$26();
      _el$48.$$click = () => {
        setActionsOpen(false);
      };
      insert(_el$48, () => action.label);
      createRenderEffect((_p$) => {
        var _v$20 = `at-action-link at-action-${action.kind}`, _v$21 = action.href;
        _v$20 !== _p$.e && className(_el$48, _p$.e = _v$20);
        _v$21 !== _p$.t && setAttribute(_el$48, "href", _p$.t = _v$21);
        return _p$;
      }, {
        e: void 0,
        t: void 0
      });
      return _el$48;
    })();
    return (() => {
      var _el$49 = _tmpl$36(), _el$50 = _el$49.firstChild, _el$51 = _el$50.firstChild;
      insert(_el$51, createComponent(Show, {
        get when() {
          return hasSearchableNav();
        },
        get children() {
          return [(() => {
            var _el$52 = _tmpl$27();
            insert(_el$52, createComponent(SearchIcon, {}));
            return _el$52;
          })(), (() => {
            var _el$53 = _tmpl$28();
            _el$53.$$input = (event) => filterTables(event.currentTarget.value);
            createRenderEffect((_p$) => {
              var _v$22 = searchLabel(), _v$23 = searchLabel();
              _v$22 !== _p$.e && setAttribute(_el$53, "placeholder", _p$.e = _v$22);
              _v$23 !== _p$.t && setAttribute(_el$53, "aria-label", _p$.t = _v$23);
              return _p$;
            }, {
              e: void 0,
              t: void 0
            });
            createRenderEffect(() => _el$53.value = query());
            return _el$53;
          })()];
        }
      }), null);
      insert(_el$51, createComponent(Show, {
        get when() {
          return moreActions().length > 0;
        },
        get children() {
          var _el$54 = _tmpl$31();
          var _ref$5 = actionsWrap;
          typeof _ref$5 === "function" ? use(_ref$5, _el$54) : actionsWrap = _el$54;
          insert(_el$54, createComponent(Button, {
            type: "button",
            variant: "ghost",
            size: "sm",
            "class": "at-new-button",
            "aria-haspopup": "menu",
            get ["aria-expanded"]() {
              return actionsOpen() ? "true" : "false";
            },
            get ["aria-label"]() {
              return t("More actions");
            },
            get title() {
              return t("Actions");
            },
            onClick: (event) => {
              event.stopPropagation();
              setActionsOpen(!actionsOpen());
            },
            get children() {
              return _tmpl$29();
            }
          }), null);
          insert(_el$54, createComponent(Show, {
            get when() {
              return actionsOpen();
            },
            get children() {
              var _el$56 = _tmpl$30();
              insert(_el$56, createComponent(For, {
                get each() {
                  return moreActions();
                },
                children: (action) => renderAction(action)
              }));
              return _el$56;
            }
          }), null);
          return _el$54;
        }
      }), null);
      insert(_el$49, createComponent(Show, {
        get when() {
          return props.model.databases;
        },
        get children() {
          var _el$57 = _tmpl$33(), _el$58 = _el$57.firstChild, _el$59 = _el$58.firstChild, _el$60 = _el$59.nextSibling, _el$61 = _el$58.nextSibling, _el$62 = _el$61.firstChild;
          insert(_el$59, () => t("Databases ({count})", {
            count: props.model.databases.length
          }));
          insert(_el$60, createComponent(Show, {
            get when() {
              return createDatabaseAction();
            },
            children: (action) => (() => {
              var _el$74 = _tmpl$37();
              createRenderEffect((_p$) => {
                var _v$26 = action().href, _v$27 = action().label || t("Create database"), _v$28 = action().label || t("Create database");
                _v$26 !== _p$.e && setAttribute(_el$74, "href", _p$.e = _v$26);
                _v$27 !== _p$.t && setAttribute(_el$74, "title", _p$.t = _v$27);
                _v$28 !== _p$.a && setAttribute(_el$74, "aria-label", _p$.a = _v$28);
                return _p$;
              }, {
                e: void 0,
                t: void 0,
                a: void 0
              });
              return _el$74;
            })()
          }));
          insert(_el$62, createComponent(For, {
            get each() {
              return visibleDatabases();
            },
            children: (db) => (() => {
              var _el$75 = _tmpl$38(), _el$76 = _el$75.firstChild;
              insert(_el$76, () => db.name);
              createRenderEffect((_p$) => {
                var _v$29 = db.href, _v$30 = t("Open database {name}", {
                  name: db.name
                }), _v$31 = t("Open database {name}", {
                  name: db.name
                });
                _v$29 !== _p$.e && setAttribute(_el$76, "href", _p$.e = _v$29);
                _v$30 !== _p$.t && setAttribute(_el$76, "title", _p$.t = _v$30);
                _v$31 !== _p$.a && setAttribute(_el$76, "aria-label", _p$.a = _v$31);
                return _p$;
              }, {
                e: void 0,
                t: void 0,
                a: void 0
              });
              return _el$75;
            })()
          }));
          insert(_el$61, createComponent(Show, {
            get when() {
              return visibleDatabases().length === 0;
            },
            get children() {
              var _el$63 = _tmpl$32();
              insert(_el$63, () => t("No matching databases."));
              return _el$63;
            }
          }), null);
          return _el$57;
        }
      }), null);
      insert(_el$49, createComponent(Show, {
        get when() {
          return props.model.tables;
        },
        get children() {
          var _el$64 = _tmpl$34(), _el$65 = _el$64.firstChild, _el$66 = _el$65.firstChild, _el$67 = _el$65.nextSibling, _el$68 = _el$67.firstChild;
          insert(_el$66, () => t("Tables ({count})", {
            count: props.model.tableCount
          }));
          var _ref$6 = tablesHost;
          typeof _ref$6 === "function" ? use(_ref$6, _el$68) : tablesHost = _el$68;
          insert(_el$67, createComponent(Show, {
            get when() {
              return emptyText();
            },
            get children() {
              var _el$69 = _tmpl$32();
              insert(_el$69, emptyText);
              return _el$69;
            }
          }), null);
          return _el$64;
        }
      }), null);
      insert(_el$49, createComponent(Show, {
        get when() {
          return props.model.logins;
        },
        get children() {
          var _el$70 = _tmpl$35(), _el$71 = _el$70.firstChild, _el$72 = _el$71.firstChild, _el$73 = _el$71.nextSibling;
          _el$71.$$click = () => setLoginsCollapsed(!loginsCollapsed());
          insert(_el$72, () => t("Logins"));
          var _ref$7 = loginsHost;
          typeof _ref$7 === "function" ? use(_ref$7, _el$73) : loginsHost = _el$73;
          createRenderEffect((_p$) => {
            var _v$24 = loginsCollapsed() ? "false" : "true", _v$25 = loginsCollapsed();
            _v$24 !== _p$.e && setAttribute(_el$71, "aria-expanded", _p$.e = _v$24);
            _v$25 !== _p$.t && (_el$73.hidden = _p$.t = _v$25);
            return _p$;
          }, {
            e: void 0,
            t: void 0
          });
          return _el$70;
        }
      }), null);
      createRenderEffect(() => setAttribute(_el$49, "aria-label", t("Database navigation")));
      return _el$49;
    })();
  }
  function pageItems(pages, current) {
    if (pages <= 7) return Array.from({
      length: pages
    }, (_, index) => index);
    const items = [0];
    const start = Math.max(1, current - 1);
    const end = Math.min(pages - 2, current + 1);
    if (start > 1) items.push("ellipsis");
    for (let page = start; page <= end; page++) items.push(page);
    if (end < pages - 2) items.push("ellipsis");
    items.push(pages - 1);
    return items;
  }
  function Pagination(props) {
    const [pageSize, setPageSize] = createSignal(25);
    const [page, setPage] = createSignal(0);
    let jumpInput;
    const [loadedRows, setLoadedRows] = createSignal(props.rows.length);
    const [loading, setLoading] = createSignal(false);
    const total = () => Math.max(props.totalRows, props.rows.length);
    const pages = createMemo(() => Math.max(1, Math.ceil(total() / pageSize())));
    const safePage = () => Math.min(Math.max(0, page()), pages() - 1);
    const rangeStart = () => safePage() * pageSize();
    const rangeEnd = () => Math.min(total(), rangeStart() + pageSize());
    const items = createMemo(() => pageItems(pages(), safePage()));
    createEffect(() => {
      const start = rangeStart();
      const end = rangeEnd();
      const loaded = loadedRows();
      props.rows.forEach((row, index) => {
        row.hidden = index < start || index >= Math.min(end, loaded);
      });
      if (end > loaded) {
        setLoading(true);
        props.ensureRows(end).then((count) => setLoadedRows(count)).catch(() => void 0).finally(() => setLoading(false));
      }
    });
    const info = () => {
      if (loading()) return t("Loading rows…");
      if (total() === 0) return t("No rows");
      return t("Showing {start}–{end} of {total} rows", {
        start: rangeStart() + 1,
        end: rangeEnd(),
        total: total()
      });
    };
    return (() => {
      var _el$77 = _tmpl$41(), _el$78 = _el$77.firstChild, _el$79 = _el$78.nextSibling, _el$80 = _el$79.firstChild, _el$81 = _el$80.firstChild, _el$82 = _el$80.nextSibling, _el$83 = _el$82.firstChild, _el$84 = _el$82.nextSibling, _el$86 = _el$84.firstChild;
      insert(_el$78, info);
      insert(_el$80, () => t("Rows per page"), _el$81);
      _el$81.addEventListener("change", (event) => {
        setPageSize(Number(event.currentTarget.value) || 25);
        setPage(0);
      });
      _el$82.addEventListener("submit", (event) => {
        event.preventDefault();
        const value = Number(jumpInput?.value);
        if (!Number.isFinite(value)) return;
        setPage(Math.min(Math.max(1, Math.trunc(value)), pages()) - 1);
        if (jumpInput) jumpInput.value = "";
      });
      var _ref$8 = jumpInput;
      typeof _ref$8 === "function" ? use(_ref$8, _el$83) : jumpInput = _el$83;
      insert(_el$82, createComponent(Button, {
        type: "submit",
        variant: "secondary",
        size: "sm",
        get disabled() {
          return loading();
        },
        get children() {
          return t("Go");
        }
      }), null);
      insert(_el$84, createComponent(Button, {
        type: "button",
        variant: "secondary",
        size: "sm",
        "class": "at-page-button at-page-prev",
        get title() {
          return t("Previous page");
        },
        get ["aria-label"]() {
          return t("Previous page");
        },
        get disabled() {
          return loading() || safePage() === 0;
        },
        onClick: () => setPage(Math.max(0, safePage() - 1)),
        get children() {
          return _tmpl$39();
        }
      }), _el$86);
      insert(_el$86, createComponent(For, {
        get each() {
          return items();
        },
        children: (item) => item === "ellipsis" ? _tmpl$42() : createComponent(Button, {
          type: "button",
          get variant() {
            return item === safePage() ? "primary" : "ghost";
          },
          size: "sm",
          get ["class"]() {
            return `at-page-number${item === safePage() ? " active" : ""}`;
          },
          get ["aria-current"]() {
            return item === safePage() ? "page" : void 0;
          },
          get disabled() {
            return loading();
          },
          onClick: () => setPage(item),
          children: item + 1
        })
      }));
      insert(_el$84, createComponent(Button, {
        type: "button",
        variant: "secondary",
        size: "sm",
        "class": "at-page-button at-page-next",
        get title() {
          return t("Next page");
        },
        get ["aria-label"]() {
          return t("Next page");
        },
        get disabled() {
          return loading() || safePage() >= pages() - 1;
        },
        onClick: () => setPage(Math.min(pages() - 1, safePage() + 1)),
        get children() {
          return _tmpl$40();
        }
      }), null);
      createRenderEffect((_p$) => {
        var _v$32 = total() <= 10, _v$33 = loading() ? "true" : "false", _v$34 = t("Rows per page"), _v$35 = loading(), _v$36 = pages(), _v$37 = t("Page"), _v$38 = t("Go to page"), _v$39 = t("Go to page");
        _v$32 !== _p$.e && (_el$77.hidden = _p$.e = _v$32);
        _v$33 !== _p$.t && setAttribute(_el$77, "aria-busy", _p$.t = _v$33);
        _v$34 !== _p$.a && setAttribute(_el$81, "aria-label", _p$.a = _v$34);
        _v$35 !== _p$.o && (_el$81.disabled = _p$.o = _v$35);
        _v$36 !== _p$.i && setAttribute(_el$83, "max", _p$.i = _v$36);
        _v$37 !== _p$.n && setAttribute(_el$83, "placeholder", _p$.n = _v$37);
        _v$38 !== _p$.s && setAttribute(_el$83, "aria-label", _p$.s = _v$38);
        _v$39 !== _p$.h && setAttribute(_el$83, "title", _p$.h = _v$39);
        return _p$;
      }, {
        e: void 0,
        t: void 0,
        a: void 0,
        o: void 0,
        i: void 0,
        n: void 0,
        s: void 0,
        h: void 0
      });
      createRenderEffect(() => _el$81.value = String(pageSize()));
      return _el$77;
    })();
  }
  function StructureTabs(props) {
    const initial = props.sections.find((section) => location.hash === `#${section.key === "foreign" ? "foreign-keys" : section.key}`)?.key || props.sections[0]?.key || "columns";
    const [active, setActive] = createSignal(initial);
    createEffect(() => {
      const activeKey = active();
      for (const section of props.sections) {
        section.panel.hidden = section.key !== activeKey;
      }
    });
    const tabs = () => props.sections.map((section) => ({
      id: section.key,
      label: section.label,
      badge: section.count
    }));
    return (() => {
      var _el$89 = _tmpl$43();
      insert(_el$89, createComponent(TabBar, {
        get tabs() {
          return tabs();
        },
        get active() {
          return active();
        },
        onSelect: (id2) => setActive(id2)
      }));
      createRenderEffect(() => setAttribute(_el$89, "aria-label", t("Table structure sections")));
      return _el$89;
    })();
  }
  function GlobalSearch(props) {
    const [open, setOpen] = createSignal(false);
    let host;
    let list = null;
    let input = null;
    let activeIndex = 0;
    const closeSearch = () => {
      if (props.element && host && props.element.parentNode !== host) {
        host.appendChild(props.element);
      }
      props.breadcrumb?.classList.remove("at-action-search-open");
      props.breadcrumb?.querySelector(".at-table-search-toggle")?.setAttribute("aria-expanded", "false");
      setOpen(false);
      if (input) input.value = "";
      if (list) list.hidden = true;
    };
    const searchEntries = () => {
      const entries = [];
      const tables = Array.from(document.querySelectorAll("#tables li"));
      for (const row of tables) {
        const select = row.querySelector("a.at-table-link, a.select");
        if (!select) continue;
        const structure = row.querySelector("a.at-table-structure, a.structure, a.view");
        const name = (structure?.textContent || select.textContent || "").trim();
        const href = select.getAttribute("href") || "";
        if (name && href) entries.push({
          name,
          href,
          kind: t("Table")
        });
      }
      for (const action of props.actions) {
        if (action.label && action.href) entries.push({
          name: action.label,
          href: action.href,
          kind: t("Action")
        });
      }
      const dbSelect = document.querySelector('select[name="db"]');
      if (dbSelect) {
        const form = document.querySelector("#jump-form");
        for (const option of Array.from(dbSelect.options)) {
          if (!option.value || option.selected) continue;
          const params = new URLSearchParams();
          if (form) {
            for (const field of Array.from(form.querySelectorAll("input"))) {
              if (field.name && field.name !== "db" && field.name !== "ns") {
                params.set(field.name, field.value);
              }
            }
          }
          params.set("db", option.value);
          const name = (option.textContent || option.value).trim();
          entries.push({
            name,
            href: `${location.pathname}?${params.toString()}`,
            kind: t("Database")
          });
        }
      }
      return entries;
    };
    const highlight = () => {
      if (!list) return;
      const rows = Array.from(list.children);
      rows.forEach((row, index) => {
        row.setAttribute("aria-selected", index === activeIndex ? "true" : "false");
        row.querySelector("a")?.classList.toggle("current", index === activeIndex);
        if (index === activeIndex) row.scrollIntoView({
          block: "nearest"
        });
      });
    };
    const renderList = () => {
      if (!list || !input) return;
      const listEl = list;
      const query = input.value.trim().toLowerCase();
      const all = searchEntries();
      const matches = query ? all.filter((entry) => entry.name.toLowerCase().includes(query)) : all;
      activeIndex = matches.length ? 0 : -1;
      listEl.replaceChildren();
      matches.forEach((entry, index) => {
        const row = document.createElement("li");
        row.id = `jump-${index}`;
        row.setAttribute("role", "option");
        row.setAttribute("aria-selected", index === activeIndex ? "true" : "false");
        const link = document.createElement("a");
        link.href = entry.href;
        link.textContent = entry.name;
        if (index === activeIndex) link.classList.add("current");
        const kind = document.createElement("small");
        kind.textContent = entry.kind;
        row.append(link, kind);
        listEl.appendChild(row);
      });
      listEl.hidden = matches.length === 0;
      highlight();
      if (query) announce(t("{count} search results", {
        count: matches.length
      }));
    };
    const focusInput = () => {
      input?.focus();
      input?.select();
    };
    const openSearch = () => {
      if (!props.element || !props.breadcrumb) return;
      props.breadcrumb.classList.remove("at-search-open");
      props.breadcrumb.classList.add("at-action-search-open");
      if (props.element.parentNode !== props.breadcrumb) props.breadcrumb.appendChild(props.element);
      setOpen(true);
      renderList();
      requestAnimationFrame(focusInput);
      setTimeout(focusInput, 0);
    };
    onMount(() => {
      if (props.element && host) {
        host.appendChild(props.element);
        props.element.classList.add("at-global-jump");
        input = props.element.querySelector("input");
        if (input) {
          input.onfocus = null;
          input.onblur = null;
          for (const attr of ["data-oninput", "data-onkeydown", "data-onsearch"]) {
            input.removeAttribute(attr);
          }
          input.placeholder = t("Search actions and tables…");
          input.addEventListener("input", renderList);
          input.addEventListener("keydown", (event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              closeSearch();
              return;
            }
            const count = list?.children.length || 0;
            if (!count) return;
            if (event.key === "ArrowDown") {
              event.preventDefault();
              activeIndex = (activeIndex + 1) % count;
              highlight();
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              activeIndex = (activeIndex - 1 + count) % count;
              highlight();
            } else if (event.key === "Enter") {
              event.preventDefault();
              const link = list?.children[activeIndex]?.querySelector("a");
              link?.click();
            }
          });
        }
        list = document.createElement("ul");
        list.id = "jump-list";
        list.setAttribute("role", "listbox");
        list.hidden = true;
        props.element.appendChild(list);
      }
      const onDocClick = (event) => {
        const target = event.target;
        if (!target) return;
        if (host?.contains(target) || props.breadcrumb?.contains(target) || props.element?.contains(target)) {
          return;
        }
        if (open()) closeSearch();
      };
      const onKey = (event) => {
        if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "k") {
          if (!props.element || !props.breadcrumb) return;
          event.preventDefault();
          event.stopPropagation();
          if (open()) focusInput();
          else openSearch();
        } else if (event.key === "Escape" && open()) {
          closeSearch();
        }
      };
      document.addEventListener("click", onDocClick);
      document.addEventListener("keydown", onKey, true);
      onCleanup(() => {
        document.removeEventListener("click", onDocClick);
        document.removeEventListener("keydown", onKey, true);
        props.breadcrumb?.classList.remove("at-action-search-open");
      });
    });
    if (!props.element || !props.breadcrumb) return null;
    return (() => {
      var _el$90 = _tmpl$44();
      var _ref$9 = host;
      typeof _ref$9 === "function" ? use(_ref$9, _el$90) : host = _el$90;
      return _el$90;
    })();
  }
  function Header(props) {
    return (() => {
      var _el$91 = _tmpl$45(), _el$92 = _el$91.firstChild, _el$93 = _el$92.firstChild, _el$94 = _el$93.firstChild, _el$95 = _el$94.firstChild, _el$96 = _el$93.nextSibling;
      insert(_el$95, createComponent(BrandMark, {}));
      insert(_el$93, createComponent(Show, {
        get when() {
          return props.model.dbSelect;
        },
        children: (select) => (() => {
          var _el$97 = _tmpl$46(), _el$98 = _el$97.firstChild;
          insert(_el$98, () => t("Database:"));
          insert(_el$97, createComponent(NativeSelectPicker, {
            get select() {
              return select();
            },
            get label() {
              return t("Database");
            },
            get placeholder() {
              return t("Select database");
            },
            skipEmpty: true,
            "class": "at-db-picker-select"
          }), null);
          return _el$97;
        })()
      }), null);
      insert(_el$96, createComponent(GlobalSearch, {
        get element() {
          return props.model.jumpSearch;
        },
        get breadcrumb() {
          return props.model.breadcrumb;
        },
        get actions() {
          return props.model.actions;
        }
      }), null);
      insert(_el$96, createComponent(Show, {
        get when() {
          return props.model.username;
        },
        get fallback() {
          return createComponent(Show, {
            get when() {
              return props.model.langSelect;
            },
            children: (select) => createComponent(NativeSelectPicker, {
              get select() {
                return select();
              },
              get label() {
                return t("Language");
              },
              "class": "at-lang-picker"
            })
          });
        },
        get children() {
          return createComponent(UserMenu, {
            get model() {
              return props.model;
            }
          });
        }
      }), null);
      createRenderEffect(() => setAttribute(_el$94, "aria-label", themeBrand().title));
      return _el$91;
    })();
  }
  function AdminerApp(props) {
    const model = props.model;
    const [sidebarCollapsed, setSidebarCollapsed] = createSignal(false);
    const [sidebarOpen, setSidebarOpen] = createSignal(false);
    let breadcrumbHost;
    let contentHost;
    let hiddenFormsHost;
    try {
      const stored = localStorage.getItem("adminerThemeSidebarCollapsed");
      setSidebarCollapsed(stored === "1" || stored === "0" ? stored === "1" : defaultSidebarCollapsed());
    } catch {
      setSidebarCollapsed(defaultSidebarCollapsed());
    }
    createEffect(() => {
      document.body.classList.add("at-has-sidebar");
      document.body.classList.toggle("at-sidebar-collapsed", sidebarCollapsed());
      document.body.classList.toggle("at-sidebar-open", sidebarOpen());
    });
    onCleanup(() => {
      document.body.classList.remove("at-has-sidebar", "at-sidebar-collapsed", "at-sidebar-open");
    });
    const toggleSidebar = () => {
      if (window.matchMedia("(max-width: 900px)").matches) {
        setSidebarOpen(!sidebarOpen());
        return;
      }
      const collapsed = !sidebarCollapsed();
      setSidebarCollapsed(collapsed);
      try {
        localStorage.setItem("adminerThemeSidebarCollapsed", collapsed ? "1" : "0");
      } catch {
      }
    };
    onMount(() => {
      if (model.breadcrumb && breadcrumbHost) breadcrumbHost.appendChild(model.breadcrumb);
      if (model.content && contentHost) contentHost.appendChild(model.content);
      if (hiddenFormsHost) {
        if (model.dbForm) hiddenFormsHost.appendChild(model.dbForm);
        if (model.langForm) hiddenFormsHost.appendChild(model.langForm);
        if (model.logoutForm) hiddenFormsHost.appendChild(model.logoutForm);
      }
    });
    if (model.loginPage) {
      return (() => {
        var _el$99 = _tmpl$47(), _el$100 = _el$99.firstChild, _el$101 = _el$100.firstChild, _el$102 = _el$101.firstChild, _el$103 = _el$102.nextSibling, _el$104 = _el$103.firstChild, _el$105 = _el$104.nextSibling, _el$106 = _el$101.nextSibling;
        insert(_el$102, createComponent(BrandMark, {
          "class": "login-logo"
        }));
        insert(_el$104, () => themeBrand().title);
        insert(_el$105, () => themeBrand().subtitle);
        var _ref$0 = contentHost;
        typeof _ref$0 === "function" ? use(_ref$0, _el$106) : contentHost = _el$106;
        createRenderEffect(() => setAttribute(_el$101, "aria-label", t("Adminer theme")));
        return _el$99;
      })();
    }
    return (() => {
      var _el$107 = _tmpl$48(), _el$108 = _el$107.firstChild, _el$109 = _el$108.firstChild, _el$110 = _el$109.nextSibling, _el$111 = _el$110.firstChild, _el$112 = _el$111.nextSibling, _el$113 = _el$108.nextSibling;
      insert(_el$107, createComponent(Header, {
        model
      }), _el$108);
      insert(_el$107, createComponent(Show, {
        get when() {
          return model.breadcrumb;
        },
        children: (breadcrumb) => createComponent(Portal, {
          get mount() {
            return breadcrumb();
          },
          get children() {
            return createComponent(Button, {
              type: "button",
              variant: "secondary",
              size: "sm",
              "class": "at-sidebar-toggle at-breadcrumb-toggle",
              get title() {
                return t("Toggle sidebar");
              },
              get ["aria-label"]() {
                return t("Toggle sidebar");
              },
              get ["aria-expanded"]() {
                return !sidebarCollapsed() || sidebarOpen() ? "true" : "false";
              },
              get icon() {
                return createComponent(SidebarIcon, {});
              },
              onClick: toggleSidebar
            });
          }
        })
      }), _el$108);
      insert(_el$108, createComponent(Sidebar, {
        model
      }), _el$109);
      _el$109.$$click = () => setSidebarOpen(false);
      var _ref$1 = breadcrumbHost;
      typeof _ref$1 === "function" ? use(_ref$1, _el$111) : breadcrumbHost = _el$111;
      var _ref$10 = contentHost;
      typeof _ref$10 === "function" ? use(_ref$10, _el$112) : contentHost = _el$112;
      var _ref$11 = hiddenFormsHost;
      typeof _ref$11 === "function" ? use(_ref$11, _el$113) : hiddenFormsHost = _el$113;
      insert(_el$107, createComponent(Show, {
        get when() {
          return model.breadcrumbActionsHost;
        },
        children: (actionsHost) => createComponent(Portal, {
          get mount() {
            return actionsHost();
          },
          get children() {
            return createComponent(BreadcrumbActions, {
              model
            });
          }
        })
      }), null);
      insert(_el$107, createComponent(Show, {
        get when() {
          return model.dataPage;
        },
        children: (dataPage) => createComponent(Show, {
          get when() {
            return dataPage().paginationHost;
          },
          get children() {
            return createComponent(Portal, {
              get mount() {
                return dataPage().paginationHost;
              },
              get children() {
                return createComponent(Pagination, {
                  get rows() {
                    return dataPage().rows;
                  },
                  get totalRows() {
                    return dataPage().totalRows;
                  },
                  get ensureRows() {
                    return dataPage().ensureRows;
                  }
                });
              }
            });
          }
        })
      }), null);
      insert(_el$107, createComponent(Show, {
        get when() {
          return model.structurePage;
        },
        children: (structurePage) => createComponent(Portal, {
          get mount() {
            return structurePage().tabsHost;
          },
          get children() {
            return createComponent(StructureTabs, {
              get sections() {
                return structurePage().sections;
              }
            });
          }
        })
      }), null);
      return _el$107;
    })();
  }
  delegateEvents(["click", "input"]);
  const prefetchCache = /* @__PURE__ */ new Map();
  const loadedExternalScripts = /* @__PURE__ */ new Set();
  let baseGlobalsReady = false;
  let pageNonce = "";
  function markBaseGlobalsReady() {
    baseGlobalsReady = true;
  }
  function capturePageNonce() {
    const current = document.currentScript;
    if (current instanceof HTMLScriptElement && current.nonce) {
      pageNonce = current.nonce;
      return;
    }
    const source = document.querySelector("script[nonce]");
    pageNonce = source ? source.nonce || source.getAttribute("nonce") || "" : "";
  }
  function isAdminerUrl(url) {
    const base = location.pathname.substring(0, location.pathname.lastIndexOf("/") + 1);
    return url.origin === location.origin && url.pathname.startsWith(base);
  }
  function eligibleLink(link) {
    if (!link || link.tagName !== "A") return null;
    const anchor = link;
    if (anchor.target && anchor.target !== "_self") return null;
    if (anchor.hasAttribute("download") || anchor.hasAttribute("onclick") || anchor.hasAttribute("data-onclick")) {
      return null;
    }
    const href = anchor.getAttribute("href");
    if (!href || href.startsWith("#") || /^(javascript|mailto|tel):/i.test(href)) return null;
    let url;
    try {
      url = new URL(anchor.href, location.href);
    } catch {
      return null;
    }
    if (!isAdminerUrl(url)) return null;
    if (url.pathname === location.pathname && url.search === location.search && url.hash) {
      return null;
    }
    return url;
  }
  function fetchPage(url) {
    const now = Date.now();
    const cached = prefetchCache.get(url);
    if (cached && now - cached.time < 1e4) return cached.promise;
    for (const [key, entry] of prefetchCache) {
      if (now - entry.time > 1e4) prefetchCache.delete(key);
    }
    const promise = fetch(url, {
      credentials: "same-origin",
      headers: { "X-Requested-With": "adminer-theme" }
    }).then(async (response) => {
      const type = response.headers.get("content-type") || "";
      if (!response.ok || !type.includes("text/html")) {
        return { ok: false, url: response.url || url, html: "" };
      }
      return { ok: true, url: response.url || url, html: await response.text() };
    }).catch((error) => {
      prefetchCache.delete(url);
      throw error;
    });
    prefetchCache.set(url, { time: now, promise });
    return promise;
  }
  function buildExternalScript(old) {
    const external = document.createElement("script");
    for (const attr of Array.from(old.attributes)) {
      if (attr.name.toLowerCase() === "nonce") continue;
      try {
        external.setAttribute(attr.name, attr.value);
      } catch {
      }
    }
    external.src = old.src;
    external.async = false;
    external.nonce = pageNonce;
    return external;
  }
  function rewriteInlineScript(source) {
    if (source.includes("const offlineMessage") && baseGlobalsReady) return "";
    if (source.includes("indexColumns") && /^const indexColumns\s*=/m.test(source)) {
      const parsed = source.match(
        /^const indexColumns\s*=\s*([\s\S]*);\s*selectFieldChange\.call\(([\s\S]*)\);\s*$/m
      );
      if (parsed) {
        return "(function(){var v=" + parsed[1] + ';try{if(typeof indexColumns!=="undefined"&&indexColumns&&typeof indexColumns==="object"){for(var k in indexColumns)delete indexColumns[k];for(var n in v)indexColumns[n]=v[n];}else{window.indexColumns=v;}}catch(e){window.indexColumns=v;}selectFieldChange.call(' + parsed[2] + ");})();";
      }
      return "(function(){\n" + source + "\n})();";
    }
    if (/^(?:const|let)\s+/m.test(source)) {
      return "(function(){\n" + source.replace(/^((?:const|let)\s+)(?=[A-Za-z_$])/gm, "var ") + "\n})();";
    }
    return source;
  }
  function executeBodyScripts() {
    const scripts = Array.from(document.body.querySelectorAll("script"));
    for (const old of scripts) {
      if (!old.parentNode) continue;
      if (old.src) {
        if (loadedExternalScripts.has(old.src)) {
          old.parentNode.removeChild(old);
          continue;
        }
        loadedExternalScripts.add(old.src);
        old.parentNode.replaceChild(buildExternalScript(old), old);
        continue;
      }
      const inline = document.createElement("script");
      for (const attr of Array.from(old.attributes)) {
        if (attr.name.toLowerCase() === "nonce") continue;
        try {
          inline.setAttribute(attr.name, attr.value);
        } catch {
        }
      }
      inline.nonce = pageNonce;
      const source = old.textContent || "";
      if (source.includes("const offlineMessage") && baseGlobalsReady) {
        old.parentNode.removeChild(old);
        continue;
      }
      const rewritten = rewriteInlineScript(source);
      if (!rewritten) {
        old.parentNode.removeChild(old);
        continue;
      }
      inline.textContent = rewritten;
      old.parentNode.replaceChild(inline, old);
    }
  }
  function replaceBody(doc) {
    const cleanClass = (doc.body.className || "").split(/\s+/).filter((name) => name && !name.startsWith("at-")).join(" ");
    document.body.className = cleanClass;
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
    const fragment = document.createDocumentFragment();
    for (const child of Array.from(doc.body.childNodes)) {
      fragment.appendChild(document.importNode(child, true));
    }
    document.body.appendChild(fragment);
  }
  function directChildren(parent, selector) {
    return Array.from(parent.children).filter((child) => child.matches(selector));
  }
  function prepareTableList(tables) {
    tables.classList.add("at-sidebar-list");
    const items = Array.from(tables.querySelectorAll("li"));
    let count = 0;
    for (const item of items) {
      const select = item.querySelector("a.select");
      const structure = item.querySelector("a.structure");
      if (!select && !structure) continue;
      count++;
      const active = Boolean(select?.classList.contains("active")) || Boolean(structure?.classList.contains("active"));
      if (select && structure) {
        const name = (structure.textContent || "").trim();
        const structureActive = structure.classList.contains("active");
        select.textContent = name;
        select.title = t("Browse {name}", { name });
        select.className = `at-table-link${active ? " active" : ""}`;
        select.setAttribute("aria-label", t("Browse table {name}", { name }));
        const editHref = structure.getAttribute("href") || "";
        try {
          const editUrl = new URL(editHref, location.href);
          editUrl.searchParams.delete("table");
          editUrl.searchParams.set("create", name);
          structure.setAttribute("href", editUrl.pathname + editUrl.search);
        } catch {
        }
        structure.textContent = "";
        const srName = document.createElement("span");
        srName.className = "at-sr-only";
        srName.textContent = name;
        structure.appendChild(srName);
        structure.title = t("Edit table {name}", { name });
        structure.setAttribute("aria-label", t("Edit table {name}", { name }));
        structure.className = "at-table-structure at-table-edit" + (structureActive ? " active" : "");
      } else if (select) {
        select.className = `at-table-link${select.classList.contains("active") ? " active" : ""}`;
      } else if (structure) {
        structure.className = `at-table-link${structure.classList.contains("active") ? " active" : ""}`;
      }
    }
    return count;
  }
  function extractActionLinks(container) {
    if (!container) return [];
    const links = Array.from(container.querySelectorAll("a"));
    return links.map((link) => {
      const href = link.getAttribute("href") || link.href;
      let kind = "other";
      let label = (link.textContent || "").trim();
      if (href.includes("create=")) {
        kind = "create";
        label = t("New table");
      } else if (href.includes("sql=")) {
        kind = "query";
        label = t("New query");
      } else if (href.includes("import=")) {
        kind = "import";
        label = t("Import");
      } else if (href.includes("dump=") || href.includes("export=")) {
        kind = "export";
        label = t("Export");
      }
      return { href, label, kind };
    });
  }
  function createActionRowButton(href) {
    const button = document.createElement("a");
    button.className = "btn btn-primary btn-sm at-add-row-button at-breadcrumb-add-row";
    button.href = href;
    button.textContent = t("New Row");
    button.title = t("Insert a new row");
    return button;
  }
  function prepareStructurePage(content) {
    let columnsPanel = null;
    const sectionPanels = [];
    for (const child of Array.from(content.children)) {
      if (!(child instanceof HTMLElement) || child.tagName !== "DIV") continue;
      if (child.classList.contains("scrollable") && !columnsPanel) {
        columnsPanel = child;
        continue;
      }
      const heading = child.querySelector(":scope > h3");
      if (!heading) continue;
      const key = heading.id === "foreign-keys" ? "foreign" : heading.id;
      if (["indexes", "foreign", "checks", "triggers"].includes(key)) {
        sectionPanels.push({ key, panel: child, heading });
      }
    }
    if (!sectionPanels.length || !columnsPanel) return null;
    columnsPanel.classList.add("at-structure-panel", "at-structure-section-panel");
    const structureTable = columnsPanel.querySelector("table");
    const columnCount = structureTable ? structureTable.querySelectorAll("tbody tr").length : 0;
    structureTable?.classList.add("at-structure-grid");
    const labels = {
      indexes: t("Indexes"),
      foreign: t("Foreign keys"),
      checks: t("Checks"),
      triggers: t("Triggers")
    };
    const empties = {
      indexes: t("No secondary indexes defined."),
      foreign: t("No foreign keys defined."),
      checks: t("No checks defined."),
      triggers: t("No triggers defined.")
    };
    const sectionLabels = {
      indexes: t("Manage indexes"),
      foreign: t("Add foreign key"),
      checks: t("Add check"),
      triggers: t("Add trigger")
    };
    const sections = [
      { key: "columns", label: t("Columns"), count: columnCount, panel: columnsPanel }
    ];
    for (const item of sectionPanels) {
      const count = item.panel.querySelectorAll("table tr, ul li").length;
      item.panel.classList.add("at-structure-section-panel");
      item.heading.hidden = true;
      for (const link of Array.from(item.panel.querySelectorAll("p.links a"))) {
        link.textContent = sectionLabels[item.key] || link.textContent;
        link.classList.add("at-panel-action");
      }
      if (!item.panel.querySelector("table, ul, ol")) {
        const empty = document.createElement("p");
        empty.className = "at-panel-empty";
        empty.textContent = empties[item.key] || t("No entries.");
        item.panel.insertBefore(empty, item.panel.firstChild);
      }
      sections.push({
        key: item.key,
        label: labels[item.key] || item.key,
        count,
        panel: item.panel
      });
    }
    const tabsHost = document.createElement("div");
    tabsHost.className = "at-section-tabs-host";
    columnsPanel.parentNode?.insertBefore(tabsHost, columnsPanel);
    return { tabsHost, sections };
  }
  function parseByteNumber(value) {
    if (typeof value === "number") return Number.isFinite(value) ? value : 0;
    if (typeof value !== "string") return 0;
    const digits = value.replace(/[^0-9]/g, "");
    return digits ? Number(digits) : 0;
  }
  function formatRowCount(value) {
    if (value === null || value === void 0) return "";
    let text = String(value).trim().replace(/^~\s*/, "");
    if (!text) return "";
    if (/^[0-9.,\s]+$/.test(text)) {
      const digits = text.replace(/[^0-9]/g, "");
      return t(digits === "1" ? "{count} row" : "{count} rows", { count: text });
    }
    if (/\brows?\b/i.test(text)) {
      text = text.replace(
        /\brows?\b/i,
        (match) => match.toLowerCase() === "row" ? t("row") : t("rows")
      );
    }
    return text;
  }
  function loadDatabaseTableSizes(targets) {
    if (!targets.length) return;
    const url = new URL(location.href);
    url.searchParams.set("script", "db");
    void fetch(url.href, {
      credentials: "same-origin",
      headers: { "X-Requested-With": "XMLHttpRequest" }
    }).then(async (response) => {
      const type = response.headers.get("content-type") || "";
      if (!response.ok || !type.includes("json")) return null;
      return await response.json();
    }).then((payload) => {
      if (!payload || typeof payload !== "object") return;
      const stats = payload;
      for (const target of targets) {
        const rowsKey = `Rows-${target.name}`;
        const rowsText = formatRowCount(stats[rowsKey]);
        if (rowsText) {
          target.rowsEl.textContent = rowsText;
          target.rowsEl.title = t("Row count");
        }
      }
    }).catch(() => {
    });
  }
  function loadDatabaseListStats(targets) {
    if (!targets.length) return;
    const url = new URL(location.href);
    url.searchParams.set("script", "connect");
    void fetch(url.href, {
      credentials: "same-origin",
      headers: { "X-Requested-With": "XMLHttpRequest" }
    }).then(async (response) => {
      const type = response.headers.get("content-type") || "";
      if (!response.ok || !type.includes("json")) return null;
      return await response.json();
    }).then((payload) => {
      if (!payload || typeof payload !== "object") return;
      const stats = payload;
      for (const target of targets) {
        const tablesKey = `tables-${target.name}`;
        const tablesValue = stats[tablesKey];
        if (tablesValue !== void 0 && tablesValue !== null) {
          const count = Number(parseByteNumber(tablesValue));
          if (Number.isFinite(count)) {
            target.tablesEl.textContent = `${count} ${count === 1 ? t("Table") : t("Tables")}`;
          }
        }
      }
    }).catch(() => {
    });
  }
  function listPageItems(pages, current) {
    if (pages <= 7) return Array.from({ length: pages }, (_, index) => index);
    const items = [0];
    const start = Math.max(1, current - 1);
    const end = Math.min(pages - 2, current + 1);
    if (start > 1) items.push("ellipsis");
    for (let page = start; page <= end; page++) items.push(page);
    if (end < pages - 2) items.push("ellipsis");
    items.push(pages - 1);
    return items;
  }
  function setupListPagination(list, items, options) {
    const host = document.createElement("div");
    host.className = "at-data-pagination at-list-pagination";
    host.hidden = true;
    const anchor = options.insertBefore || list.nextSibling;
    if (anchor?.parentNode) anchor.parentNode.insertBefore(host, anchor);
    else list.parentNode?.appendChild(host);
    if (!items.length) {
      return { setOnChange() {
      } };
    }
    let pageSize = 25;
    let page = 0;
    let onChange = null;
    const info = document.createElement("span");
    info.className = "at-pagination-info";
    const controls = document.createElement("div");
    controls.className = "at-pagination-controls";
    const sizeLabel = document.createElement("label");
    sizeLabel.className = "at-page-size";
    sizeLabel.append(document.createTextNode(options.unitLabel));
    const sizeSelect = document.createElement("select");
    sizeSelect.setAttribute("aria-label", options.unitLabel);
    for (const value of [25, 50, 100]) {
      const choice = document.createElement("option");
      choice.value = String(value);
      choice.textContent = String(value);
      sizeSelect.appendChild(choice);
    }
    sizeSelect.value = String(pageSize);
    sizeLabel.appendChild(sizeSelect);
    const nav = document.createElement("span");
    nav.className = "at-page-nav";
    const prev = document.createElement("button");
    prev.type = "button";
    prev.className = "at-page-button at-page-prev";
    prev.title = t("Previous page");
    prev.setAttribute("aria-label", t("Previous page"));
    const prevGlyph = document.createElement("span");
    prevGlyph.setAttribute("aria-hidden", "true");
    prevGlyph.textContent = "‹";
    prev.appendChild(prevGlyph);
    const numbers = document.createElement("span");
    numbers.className = "at-page-numbers";
    const next = document.createElement("button");
    next.type = "button";
    next.className = "at-page-button at-page-next";
    next.title = t("Next page");
    next.setAttribute("aria-label", t("Next page"));
    const nextGlyph = document.createElement("span");
    nextGlyph.setAttribute("aria-hidden", "true");
    nextGlyph.textContent = "›";
    next.appendChild(nextGlyph);
    nav.append(prev, numbers, next);
    controls.append(sizeLabel, nav);
    host.append(info, controls);
    const render2 = () => {
      const total = items.length;
      const pages = Math.max(1, Math.ceil(total / pageSize));
      page = Math.min(Math.max(0, page), pages - 1);
      const show = total > pageSize;
      host.hidden = !show;
      const start = show ? page * pageSize : 0;
      const end = show ? Math.min(total, start + pageSize) : total;
      items.forEach((item, index) => {
        item.hidden = index < start || index >= end;
      });
      if (show) {
        info.textContent = t("Showing {start}–{end} of {total} {unit}", {
          start: start + 1,
          end,
          total,
          unit: options.unit
        });
        prev.disabled = page === 0;
        next.disabled = page >= pages - 1;
        numbers.replaceChildren();
        for (const entry of listPageItems(pages, page)) {
          if (entry === "ellipsis") {
            const ellipsis = document.createElement("span");
            ellipsis.className = "at-page-ellipsis";
            ellipsis.textContent = "…";
            numbers.appendChild(ellipsis);
            continue;
          }
          const button = document.createElement("button");
          button.type = "button";
          button.className = `at-page-number${entry === page ? " active" : ""}`;
          button.textContent = String(entry + 1);
          button.setAttribute("aria-label", t("Page {number}", { number: entry + 1 }));
          if (entry === page) button.setAttribute("aria-current", "page");
          button.addEventListener("click", () => {
            page = entry;
            render2();
          });
          numbers.appendChild(button);
        }
      }
      onChange?.();
    };
    prev.addEventListener("click", () => {
      if (page > 0) {
        page -= 1;
        render2();
      }
    });
    next.addEventListener("click", () => {
      page += 1;
      render2();
    });
    sizeSelect.addEventListener("change", () => {
      pageSize = Number(sizeSelect.value) || 25;
      page = 0;
      render2();
    });
    render2();
    return {
      setOnChange(callback) {
        onChange = callback;
        callback();
      }
    };
  }
  function prepareDatabasePage(content) {
    const heading = content.querySelector("#tables-views");
    if (!heading) return null;
    const section = heading.parentElement;
    if (!section || !content.contains(section)) return null;
    const form = section.querySelector(":scope > form");
    const table = form?.querySelector(".scrollable table, table");
    if (!form || !table) return null;
    const rows = Array.from(table.querySelectorAll("tbody tr"));
    const entries = [];
    for (const row of rows) {
      const checkbox = row.querySelector(
        'input[type="checkbox"][name="tables[]"], input[type="checkbox"][name="views[]"]'
      );
      const link = row.querySelector("th.sticky a[href], th a[href]");
      if (!checkbox || !link) continue;
      const name = (link.textContent || "").trim();
      if (!name) continue;
      let dataHref = link.getAttribute("href") || "";
      let editHref = dataHref;
      try {
        const structureUrl = new URL(editHref, location.href);
        const dataUrl = new URL(structureUrl.href);
        dataUrl.searchParams.delete("table");
        dataUrl.searchParams.set("select", name);
        dataHref = dataUrl.pathname + dataUrl.search;
        editHref = structureUrl.pathname + structureUrl.search;
      } catch {
      }
      const rowsCell = Array.from(row.children).find(
        (cell) => cell instanceof HTMLTableCellElement && cell.id.startsWith("Rows-")
      );
      const engineCell = Array.from(row.children).find(
        (cell) => cell instanceof HTMLTableCellElement && cell.id.startsWith("Engine-")
      );
      const collationCell = Array.from(row.children).find(
        (cell) => cell instanceof HTMLTableCellElement && cell.id.startsWith("Collation-")
      );
      entries.push({
        name,
        dataHref,
        editHref,
        isView: checkbox.name === "views[]" || Boolean(row.querySelector('a[href*="view="]')),
        checkbox,
        initialRows: formatRowCount(rowsCell?.textContent),
        engine: (engineCell?.textContent || "").trim(),
        collation: (collationCell?.textContent || "").trim()
      });
    }
    const hiddenInputs = Array.from(form.querySelectorAll('input[type="hidden"]'));
    const searchFieldset = form.querySelector(":scope > fieldset");
    const searchOp = searchFieldset?.querySelector('select[name="op"]') || null;
    const searchQuery = searchFieldset?.querySelector('input[name="query"]') || null;
    const searchSubmit = searchFieldset?.querySelector('input[type="submit"][name="search"]') || null;
    const searchResults = form.querySelector(":scope > ul");
    searchResults?.classList.add("at-database-search-results");
    const breadcrumb = content.querySelector("#breadcrumb");
    if (breadcrumb && searchQuery && !breadcrumb.querySelector(".at-database-search-form")) {
      const searchForm = document.createElement("form");
      searchForm.method = "post";
      searchForm.action = location.pathname + location.search;
      searchForm.className = "at-data-filter-form at-database-search-form";
      for (const hidden of hiddenInputs) {
        const clone = hidden.cloneNode(true);
        stripAdminerEvents(clone);
        searchForm.appendChild(clone);
      }
      if (searchOp) {
        searchOp.classList.add("at-database-search-op");
        searchOp.setAttribute("aria-label", t("Search operator"));
        searchOp.title = t("Search operator");
        stripAdminerEvents(searchOp);
        searchForm.appendChild(searchOp);
      }
      searchQuery.classList.add("at-search-input");
      searchQuery.placeholder = t("Search across table data…");
      searchQuery.setAttribute("aria-label", t("Search table data"));
      stripAdminerEvents(searchQuery);
      searchForm.appendChild(searchQuery);
      if (searchSubmit) {
        searchSubmit.classList.add("at-search-submit");
        searchSubmit.value = t("Search");
        searchSubmit.setAttribute("aria-label", t("Search table data"));
        stripAdminerEvents(searchSubmit);
        searchForm.appendChild(searchSubmit);
      } else {
        const fallback = document.createElement("input");
        fallback.type = "submit";
        fallback.className = "at-search-submit";
        fallback.value = t("Search");
        fallback.setAttribute("aria-label", t("Search table data"));
        searchForm.appendChild(fallback);
      }
      const trail = document.createElement("span");
      trail.className = "at-breadcrumb-trail";
      while (breadcrumb.firstChild) trail.appendChild(breadcrumb.firstChild);
      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = "at-table-search-toggle at-database-search-toggle";
      toggle.title = t("Search table data");
      toggle.setAttribute("aria-label", t("Search table data"));
      const searchOpen = Boolean(searchResults);
      toggle.setAttribute("aria-expanded", searchOpen ? "true" : "false");
      if (searchOpen) breadcrumb.classList.add("at-search-open");
      toggle.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        const open = !breadcrumb.classList.contains("at-search-open");
        breadcrumb.classList.toggle("at-search-open", open);
        toggle.setAttribute("aria-expanded", open ? "true" : "false");
        if (open) {
          requestAnimationFrame(() => {
            searchQuery.focus();
            searchQuery.select();
          });
        }
      });
      searchQuery.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
          breadcrumb.classList.remove("at-search-open");
          toggle.setAttribute("aria-expanded", "false");
        }
      });
      breadcrumb.appendChild(trail);
      breadcrumb.appendChild(searchForm);
      breadcrumb.appendChild(toggle);
    }
    const footer = form.querySelector(":scope > .footer");
    const footerFieldsets = footer ? Array.from(footer.querySelectorAll(":scope > div > fieldset")) : [];
    for (const fieldset of footerFieldsets) {
      for (const button of Array.from(fieldset.querySelectorAll('input[type="submit"]'))) {
        button.disabled = true;
      }
    }
    const list = document.createElement("ul");
    list.className = "at-database-list at-database-bulk-list";
    const rowTargets = [];
    for (const entry of entries) {
      const item = document.createElement("li");
      const selectWrap = document.createElement("label");
      selectWrap.className = "at-database-select-wrap";
      selectWrap.title = t("Select {name}", { name: entry.name });
      entry.checkbox.classList.add("at-database-select");
      entry.checkbox.checked = false;
      entry.checkbox.setAttribute("aria-label", t("Select {name}", { name: entry.name }));
      selectWrap.appendChild(entry.checkbox);
      item.appendChild(selectWrap);
      const dataLink = document.createElement("a");
      dataLink.className = "at-table-link at-database-link";
      dataLink.href = entry.dataHref;
      dataLink.textContent = entry.name;
      const meta = [entry.engine, entry.collation].filter(Boolean).join(" · ");
      dataLink.title = meta ? `${t("Browse {name}", { name: entry.name })} (${meta})` : t("Browse {name}", { name: entry.name });
      dataLink.setAttribute("aria-label", t("Browse {name}", { name: entry.name }));
      if (entry.isView) {
        const kind = document.createElement("span");
        kind.className = "at-database-kind";
        kind.textContent = t("View");
        dataLink.appendChild(kind);
      }
      item.appendChild(dataLink);
      const count = document.createElement("span");
      count.className = "at-database-meta at-database-rows";
      count.setAttribute("aria-label", `${entry.name}: ${t("Row count")}`);
      count.textContent = entry.initialRows;
      count.title = t("Row count");
      item.appendChild(count);
      rowTargets.push({ name: entry.name, rowsEl: count });
      const editLink = document.createElement("a");
      editLink.className = "at-table-structure at-table-edit at-database-edit";
      editLink.href = entry.editHref;
      editLink.title = t("Edit table {name}", { name: entry.name });
      editLink.setAttribute("aria-label", t("Edit table {name}", { name: entry.name }));
      item.appendChild(editLink);
      list.appendChild(item);
    }
    if (!entries.length) {
      const empty = document.createElement("p");
      empty.className = "at-data-empty";
      empty.textContent = t("No tables or views in this database.");
      list.appendChild(empty);
    }
    const toolbar = document.createElement("div");
    toolbar.className = "at-database-list-toolbar at-database-list-header";
    const selectAllLabel = document.createElement("label");
    selectAllLabel.className = "at-database-select-all";
    selectAllLabel.title = t("Select all tables");
    const selectAll = document.createElement("input");
    selectAll.type = "checkbox";
    selectAll.setAttribute("aria-label", t("Select all tables"));
    selectAllLabel.appendChild(selectAll);
    const headerCell = (className2, label) => {
      const span = document.createElement("span");
      span.className = `at-database-col ${className2}`;
      span.textContent = label;
      return span;
    };
    toolbar.append(
      selectAllLabel,
      headerCell("at-database-col-name", t("Table name")),
      headerCell("at-database-col-rows", t("Row count")),
      headerCell("at-database-col-actions", t("Actions"))
    );
    const bulk = document.createElement("div");
    bulk.className = "at-database-bulk";
    bulk.hidden = true;
    for (const fieldset of footerFieldsets) bulk.appendChild(fieldset);
    form.classList.add("at-database-bulk-form");
    const children = [...hiddenInputs];
    if (searchResults) children.push(searchResults);
    children.push(toolbar, list, bulk);
    form.replaceChildren(...children);
    const boxes = entries.map((entry) => entry.checkbox);
    const bulkButtons = Array.from(
      bulk.querySelectorAll(
        'input[type="submit"], button[type="submit"]'
      )
    );
    const selectedSpans = Array.from(
      form.querySelectorAll("#selected, #selected3")
    );
    const selectedLegendCounts = Array.from(
      form.querySelectorAll("fieldset > legend")
    ).filter((legend) => /selected|move to another database/i.test(legend.textContent || ""));
    const updateSelection = () => {
      const count = boxes.filter((box) => box.checked).length;
      for (const span of selectedSpans) span.textContent = `(${count})`;
      for (const legend of selectedLegendCounts) {
        const span = legend.querySelector("#selected, #selected3");
        if (span) span.textContent = `(${count})`;
      }
      for (const button of bulkButtons) button.disabled = count === 0;
      bulk.hidden = count === 0 || bulk.childElementCount === 0;
      const visibleBoxes = boxes.filter((box) => {
        const item = box.closest("li");
        return !item?.hidden;
      });
      const visibleSelected = visibleBoxes.filter((box) => box.checked).length;
      selectAll.checked = visibleBoxes.length > 0 && visibleSelected === visibleBoxes.length;
      selectAll.indeterminate = visibleSelected > 0 && visibleSelected < visibleBoxes.length;
    };
    const listPager = setupListPagination(
      list,
      Array.from(list.querySelectorAll(":scope > li")),
      { unit: t("tables"), unitLabel: t("Tables per page"), insertBefore: bulk }
    );
    listPager.setOnChange(updateSelection);
    selectAll.addEventListener("change", () => {
      for (const box of boxes) {
        const item = box.closest("li");
        if (item?.hidden) continue;
        box.checked = selectAll.checked;
      }
      updateSelection();
    });
    for (const box of boxes) box.addEventListener("change", updateSelection);
    for (const item of Array.from(list.querySelectorAll(":scope > li"))) {
      item.addEventListener("click", (event) => {
        const target = event.target instanceof Element ? event.target : null;
        if (!target || target.closest("a, input, button, label")) return;
        const box = item.querySelector(".at-database-select");
        if (!box) return;
        box.checked = !box.checked;
        box.dispatchEvent(new Event("change", { bubbles: true }));
      });
    }
    updateSelection();
    const databaseActions = [];
    const actionDefs = [
      [t("New table"), "create"],
      [t("New view"), "view"],
      [t("New procedure"), "procedure"],
      [t("New function"), "function"],
      [t("New event"), "event"]
    ];
    const actionParams = [
      "select",
      "table",
      "create",
      "view",
      "procedure",
      "function",
      "event",
      "edit",
      "dump",
      "import",
      "sql",
      "schema",
      "database",
      "indexes",
      "foreign",
      "check",
      "trigger"
    ];
    for (const [label, param] of actionDefs) {
      const url = new URL(location.href);
      for (const key of actionParams) url.searchParams.delete(key);
      url.searchParams.set(param, "");
      databaseActions.push({
        href: url.pathname + url.search,
        label,
        kind: "create"
      });
    }
    const extras = [];
    for (const div of directChildren(content, "div")) {
      const extraHeading = div.querySelector(":scope > h3");
      if (!extraHeading || !["routines", "events"].includes(extraHeading.id)) continue;
      const hasEntries = Boolean(div.querySelector("table tr, ul li, ol li"));
      if (!hasEntries) {
        div.remove();
        continue;
      }
      div.classList.add("at-database-section");
      div.querySelector(":scope > p.links")?.remove();
      extras.push(div);
    }
    const workspace = document.createElement("div");
    workspace.className = "at-data-workspace at-database-workspace";
    workspace.appendChild(form);
    for (const extra of extras) workspace.appendChild(extra);
    for (const h2 of directChildren(content, "h2")) h2.remove();
    for (const links of directChildren(content, "p.links")) links.remove();
    for (const plugins of Array.from(content.querySelectorAll(".plugins"))) {
      plugins.remove();
    }
    section.replaceWith(workspace);
    content.classList.add("at-database-page");
    loadDatabaseTableSizes(rowTargets);
    return databaseActions;
  }
  function prepareDatabaseListPage(content) {
    const links = Array.from(
      content.querySelectorAll(
        'table th a[id^="Db-"], table th a[id^="db-"], table th a[href*="db="]'
      )
    );
    if (!links.length) return null;
    const table = links[0].closest("table");
    if (!table) return null;
    const form = links[0].closest("form");
    const entries = [];
    for (const link of links) {
      const href = link.getAttribute("href") || "";
      const name = (link.textContent || "").trim();
      if (!href || !name) continue;
      entries.push({ name, href });
    }
    let databaseCreate = null;
    for (const linksEl of directChildren(content, "p.links")) {
      for (const link of Array.from(linksEl.querySelectorAll("a[href]"))) {
        const href = link.getAttribute("href") || "";
        if (!/[?&]database=/.test(href) || /[?&]db=/.test(href)) continue;
        databaseCreate = {
          href,
          label: (link.textContent || "").trim() || t("Create database"),
          kind: "database"
        };
        break;
      }
      if (databaseCreate) break;
    }
    const workspace = document.createElement("div");
    workspace.className = "at-data-workspace at-database-workspace at-databases-workspace";
    const header = document.createElement("div");
    header.className = "at-database-list-toolbar at-database-list-header at-database-selector-header";
    for (const [className2, label] of [
      ["at-database-col-name", t("Database")],
      ["at-database-col-rows", t("Tables")],
      ["at-database-col-actions", t("Actions")]
    ]) {
      const span = document.createElement("span");
      span.className = `at-database-col ${className2}`;
      span.textContent = label;
      header.appendChild(span);
    }
    const list = document.createElement("ul");
    list.className = "at-database-list";
    const listTargets = [];
    const actionParams = [
      "select",
      "table",
      "create",
      "view",
      "procedure",
      "function",
      "event",
      "edit",
      "dump",
      "import",
      "sql",
      "schema",
      "database",
      "indexes",
      "foreign",
      "check",
      "trigger"
    ];
    for (const entry of entries) {
      const item = document.createElement("li");
      const link = document.createElement("a");
      link.className = "at-table-link at-database-link at-database-open";
      link.href = entry.href;
      link.textContent = entry.name;
      link.title = t("Open {name}", { name: entry.name });
      link.setAttribute("aria-label", t("Open database {name}", { name: entry.name }));
      item.appendChild(link);
      const tables = document.createElement("span");
      tables.className = "at-database-meta at-database-tables";
      tables.setAttribute("aria-label", `${entry.name}: ${t("Tables")}`);
      item.appendChild(tables);
      const schemaLink = document.createElement("a");
      schemaLink.className = "at-database-schema-link";
      const schemaUrl = new URL(entry.href, location.href);
      for (const key of actionParams) schemaUrl.searchParams.delete(key);
      schemaUrl.searchParams.set("schema", "");
      schemaLink.href = schemaUrl.pathname + schemaUrl.search;
      schemaLink.textContent = t("Schema");
      schemaLink.title = t("Database schema for {name}", { name: entry.name });
      schemaLink.setAttribute("aria-label", t("Database schema for {name}", { name: entry.name }));
      item.appendChild(schemaLink);
      listTargets.push({ name: entry.name, tablesEl: tables });
      list.appendChild(item);
    }
    if (entries.length) {
      workspace.appendChild(header);
      workspace.appendChild(list);
      setupListPagination(
        list,
        Array.from(list.querySelectorAll(":scope > li")),
        { unit: t("databases"), unitLabel: t("Databases per page") }
      );
      loadDatabaseListStats(listTargets);
    } else {
      const empty = document.createElement("p");
      empty.className = "at-data-empty";
      empty.textContent = t("No databases available.");
      workspace.appendChild(empty);
    }
    for (const h2 of directChildren(content, "h2")) h2.remove();
    for (const linksEl of directChildren(content, "p.links")) linksEl.remove();
    for (const p of directChildren(content, "p")) {
      if (!p.classList.contains("message") && !p.classList.contains("error")) p.remove();
    }
    for (const plugins of Array.from(content.querySelectorAll(".plugins"))) {
      plugins.remove();
    }
    (form || table).replaceWith(workspace);
    content.classList.add("at-databases-page");
    return { links: entries, databaseCreate };
  }
  const INLINE_PENDING_STORAGE_KEY = "adminerThemePendingInlineEdits";
  const INLINE_VALUE_SELECTOR = 'input[name^="val["], textarea[name^="val["]';
  const EDIT_VALUE_HINT = "Click to edit value (Shift+click opens full edit form)";
  function supportsHoverHints() {
    return typeof window.matchMedia !== "function" || window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  }
  function syncEditHint(cell) {
    if (cell.hasAttribute("data-at-edit-href") && supportsHoverHints()) {
      cell.title = t(EDIT_VALUE_HINT);
    } else {
      cell.removeAttribute("title");
    }
  }
  function inlinePageKey() {
    return `${location.pathname}${location.search}`;
  }
  function readPendingInlineState() {
    try {
      const raw = sessionStorage.getItem(INLINE_PENDING_STORAGE_KEY);
      if (!raw) return null;
      sessionStorage.removeItem(INLINE_PENDING_STORAGE_KEY);
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") return null;
      const state = parsed;
      if (state.url !== inlinePageKey() || !Array.isArray(state.edits) || !state.edits.length) {
        return null;
      }
      return {
        url: state.url,
        edits: state.edits.filter(
          (edit) => Boolean(edit) && typeof edit.cellId === "string" && typeof edit.name === "string" && typeof edit.value === "string"
        ),
        scrollY: typeof state.scrollY === "number" ? state.scrollY : void 0
      };
    } catch {
      return null;
    }
  }
  function storePendingInlineState(state) {
    try {
      if (state) sessionStorage.setItem(INLINE_PENDING_STORAGE_KEY, JSON.stringify(state));
      else sessionStorage.removeItem(INLINE_PENDING_STORAGE_KEY);
    } catch {
    }
  }
  function setupDataCellNavigation(table, resultForm, navigate) {
    const originalCellMarkup = /* @__PURE__ */ new WeakMap();
    const valueInputs = () => Array.from(
      resultForm.querySelectorAll(INLINE_VALUE_SELECTOR)
    );
    const syncNativeSave = () => {
      const save = resultForm.querySelector("#save");
      if (save) save.disabled = valueInputs().length === 0;
    };
    const openCell = (cell) => {
      const href = cell.getAttribute("data-at-edit-href");
      if (!href) return false;
      navigate(new URL(href, location.href).href, { push: true, scroll: 0 });
      return true;
    };
    const decorateInlineCell = (cell) => {
      cell.classList.add("at-inline-editing");
      cell.removeAttribute("title");
      for (const old of Array.from(cell.querySelectorAll(".at-inline-actions"))) old.remove();
      const input = cell.querySelector(
        "input, textarea"
      );
      if (!input) return;
      const actions = document.createElement("div");
      actions.className = "at-inline-actions";
      const save = document.createElement("button");
      save.type = "button";
      save.className = "at-inline-save";
      save.textContent = "✓";
      save.dataset.actionLabel = t("Save");
      save.setAttribute("aria-label", t("Save changes"));
      const cancel = document.createElement("button");
      cancel.type = "button";
      cancel.className = "at-inline-cancel";
      cancel.textContent = "✕";
      cancel.dataset.actionLabel = t("Cancel");
      cancel.setAttribute("aria-label", t("Cancel editing this cell"));
      actions.append(save, cancel);
      cell.appendChild(actions);
      const cancelCell = () => {
        const markup = originalCellMarkup.get(cell);
        if (markup === void 0) return;
        originalCellMarkup.delete(cell);
        cell.classList.remove("at-inline-editing");
        cell.innerHTML = markup;
        syncEditHint(cell);
        syncNativeSave();
        if (cell.tabIndex >= 0) cell.focus();
      };
      const saveCell = () => {
        const value = cell.querySelector(
          INLINE_VALUE_SELECTOR
        );
        if (!value) return;
        const pending = [];
        for (const other of valueInputs()) {
          if (cell.contains(other)) continue;
          const otherCell = other.closest("td");
          if (!otherCell?.id) continue;
          pending.push({ cellId: otherCell.id, name: other.name, value: other.value });
        }
        storePendingInlineState(
          pending.length ? { url: inlinePageKey(), edits: pending, scrollY: window.scrollY } : null
        );
        const form = document.createElement("form");
        form.method = "post";
        form.action = location.href;
        form.hidden = true;
        for (const hidden of Array.from(
          resultForm.querySelectorAll('input[type="hidden"]')
        )) {
          if (!hidden.name || hidden.name === "PHP_SESSION_UPLOAD_PROGRESS") continue;
          const field2 = document.createElement("input");
          field2.type = "hidden";
          field2.name = hidden.name;
          field2.value = hidden.value;
          form.appendChild(field2);
        }
        const field = document.createElement("input");
        field.type = "hidden";
        field.name = value.name;
        field.value = value.value;
        form.appendChild(field);
        document.body.appendChild(form);
        form.submit();
      };
      for (const button of [save, cancel]) {
        button.addEventListener("mousedown", (event) => event.preventDefault());
      }
      save.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        saveCell();
      });
      cancel.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        cancelCell();
      });
      input.addEventListener("keydown", (event) => {
        const key = event;
        if (key.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          cancelCell();
          return;
        }
        const enter = key.key === "Enter" && !key.shiftKey && !key.altKey;
        if (!enter) return;
        if (input.tagName === "TEXTAREA" && !(key.ctrlKey || key.metaKey)) return;
        event.preventDefault();
        event.stopPropagation();
        saveCell();
      });
    };
    const startInlineEdit = (cell) => {
      if (cell.classList.contains("at-inline-editing")) {
        cell.querySelector("input, textarea")?.focus();
        return true;
      }
      const original = cell.innerHTML;
      cell.dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          cancelable: true,
          ctrlKey: true,
          metaKey: true
        })
      );
      if (!cell.querySelector("input, textarea")) return false;
      originalCellMarkup.set(cell, original);
      decorateInlineCell(cell);
      return true;
    };
    let pointerDown = null;
    table.addEventListener("pointerdown", (event) => {
      pointerDown = { x: event.clientX, y: event.clientY, pointerType: event.pointerType };
    });
    table.addEventListener("pointercancel", () => {
      pointerDown = null;
    });
    table.addEventListener("click", (event) => {
      const start = pointerDown;
      pointerDown = null;
      const target = event.target instanceof Element ? event.target : null;
      const cell = target?.closest("td.at-data-cell");
      if (!cell || !target || !cell.hasAttribute("data-at-edit-href")) return;
      if (target.closest("a, button, input, select, textarea, label")) return;
      const moved = start ? Math.hypot(event.clientX - start.x, event.clientY - start.y) : 0;
      if (moved > 8) return;
      const selection = window.getSelection?.();
      if (selection && !selection.isCollapsed && String(selection).length) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.shiftKey) {
        if (openCell(cell)) {
          event.preventDefault();
          event.stopPropagation();
        }
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (!startInlineEdit(cell)) openCell(cell);
    });
    table.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest("input, textarea, button, a, select, label")) return;
      const cell = target?.closest("td.at-data-cell");
      if (!cell || !cell.hasAttribute("data-at-edit-href")) return;
      event.preventDefault();
      if (!startInlineEdit(cell)) openCell(cell);
    });
    const pendingState = readPendingInlineState();
    if (pendingState) {
      let attempts = 0;
      const restore = () => {
        if (!table.isConnected || !table.querySelector("td.at-data-cell")) {
          attempts++;
          if (attempts < 30) requestAnimationFrame(restore);
          return;
        }
        let restored = 0;
        for (const edit of pendingState.edits) {
          const cell = document.getElementById(edit.cellId);
          if (!(cell instanceof HTMLTableCellElement) || !cell.classList.contains("at-data-cell")) {
            continue;
          }
          if (!startInlineEdit(cell)) continue;
          const input = cell.querySelector(
            INLINE_VALUE_SELECTOR
          );
          if (!input || input.name !== edit.name) continue;
          input.value = edit.value;
          restored++;
        }
        if (restored && typeof pendingState.scrollY === "number") {
          window.scrollTo(0, pendingState.scrollY);
        }
      };
      requestAnimationFrame(restore);
    }
  }
  function stripAdminerEvents(el2) {
    for (const attr of Array.from(el2.attributes)) {
      if (attr.name.startsWith("data-on")) el2.removeAttribute(attr.name);
    }
  }
  function readDataColumnMeta(headerRow) {
    if (!headerRow) return [];
    return Array.from(headerRow.children).map((child) => {
      if (!(child instanceof HTMLElement)) return { label: "", typeText: "" };
      const clone = child.cloneNode(true);
      for (const hidden of Array.from(clone.querySelectorAll(".column"))) hidden.remove();
      const labelled = clone.querySelector("[title]");
      const title = (labelled?.getAttribute("title") || clone.getAttribute("title") || "").toLowerCase();
      const label = (clone.textContent || "").replace(/\s+/g, " ").trim();
      return { label, typeText: `${label} ${title}`.toLowerCase() };
    });
  }
  function formatByteCount(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes >= 10240 ? 0 : 1)} KiB`;
    return `${(bytes / 1024 / 1024).toFixed(1)} MiB`;
  }
  function statusTone(value) {
    const lower = value.toLowerCase();
    if (/^(completed|complete|active|enabled|success|shipped|paid|approved|done|pro|enterprise)$/.test(lower)) return "good";
    if (/^(pending|processing|queued|draft|warning|warn|trial|free)$/.test(lower)) return "warn";
    if (/^(cancelled|canceled|failed|error|disabled|inactive|rejected|blocked)$/.test(lower)) return "danger";
    if (/^(open|new|info|review|scheduled)$/.test(lower)) return "info";
    return "neutral";
  }
  function tsvCell(value) {
    return value.replace(/[\t\r\n]+/g, " ").trim();
  }
  function cellCopyValue(cell) {
    if (cell.dataset.atCopyValue !== void 0) return cell.dataset.atCopyValue;
    const clone = cell.cloneNode(true);
    for (const extra of Array.from(
      clone.querySelectorAll("button, .at-json-pretty, .at-inline-actions, .at-text-toggle")
    )) {
      extra.remove();
    }
    if (clone.classList.contains("at-value-empty")) return "";
    if (clone.classList.contains("at-value-null")) return "NULL";
    return (clone.textContent || "").trim();
  }
  function copyGlyphButton(className2, label) {
    const button = document.createElement("button");
    button.type = "button";
    button.tabIndex = -1;
    button.className = className2;
    button.title = label;
    button.setAttribute("aria-label", label);
    button.innerHTML = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="5" width="8" height="8" rx="1.5"></rect><path d="M3.5 10.5A1.5 1.5 0 0 1 2 9V3.5A1.5 1.5 0 0 1 3.5 2H9a1.5 1.5 0 0 1 1.5 1.5"></path></svg>';
    return button;
  }
  function enhanceDataCell(cell, meta) {
    if (cell.dataset.atEnhanced === "1") return;
    cell.dataset.atEnhanced = "1";
    for (const anchor of Array.from(cell.querySelectorAll("a[href]"))) {
      const href = anchor.getAttribute("href") || "";
      if (/^(mailto:|https?:\/\/|\/\/)/i.test(href)) {
        const fragment = document.createDocumentFragment();
        while (anchor.firstChild) fragment.appendChild(anchor.firstChild);
        anchor.replaceWith(fragment);
      }
    }
    const rawTrim = (cell.textContent || "").trim();
    const metaText = meta?.typeText || "";
    const label = meta?.label || "";
    const existingValue = cell.dataset.value;
    let copyValue = rawTrim;
    let skipCopyCache = false;
    const nullElement = cell.querySelector("i");
    const isNull = Boolean(
      nullElement && (nullElement.textContent || "").trim().toUpperCase() === "NULL"
    );
    if (isNull) {
      cell.classList.add("at-value-null");
      copyValue = "NULL";
      if (cell.dataset.value === void 0) cell.dataset.value = "";
    } else if (rawTrim === "" && !cell.querySelector("input, textarea, select, button")) {
      cell.classList.add("at-value-empty");
      const mark = document.createElement("span");
      mark.className = "at-empty-mark";
      mark.textContent = "∅";
      mark.title = t("Empty string");
      mark.setAttribute("aria-label", t("Empty string"));
      cell.replaceChildren(mark);
      copyValue = "";
      if (cell.dataset.value === void 0) cell.dataset.value = "";
    } else if (!cell.querySelector("input, textarea, select")) {
      const valueForEdit = existingValue ?? rawTrim;
      const isBool = /\bbool(ean)?\b|tinyint\(1\)/.test(metaText) || /^(is|has)_/.test(label.toLowerCase());
      const valueLower = rawTrim.toLowerCase();
      const isBoolValue = isBool && /^(0|1|true|false|yes|no)$/.test(valueLower);
      const isStatusColumn = /\benum\b/.test(metaText) || /^(status|state|tier)$/i.test(label);
      const isStatusValue = isStatusColumn && rawTrim.length > 0 && rawTrim.length <= 28 && !/\s{2,}|\n/.test(rawTrim) && !cell.querySelector("a");
      const blobMatch = /^(\d+)\s+bytes?$/i.exec(rawTrim);
      let parsedJson = null;
      let isJson = false;
      if ((/\bjson\b/.test(metaText) || Boolean(cell.querySelector("code.jush-json")) || /^[\[{]/.test(rawTrim)) && (rawTrim.startsWith("{") || rawTrim.startsWith("["))) {
        try {
          parsedJson = JSON.parse(rawTrim);
          isJson = true;
        } catch {
          isJson = false;
        }
      }
      if (isBoolValue) {
        cell.classList.add("at-value-bool");
        const truthy = valueLower === "1" || valueLower === "true" || valueLower === "yes";
        const pill = document.createElement("span");
        pill.className = `at-bool-pill ${truthy ? "at-bool-true" : "at-bool-false"}`;
        pill.textContent = truthy ? "true" : "false";
        cell.replaceChildren(pill);
        copyValue = rawTrim;
        if (cell.dataset.value === void 0) cell.dataset.value = valueForEdit;
      } else if (blobMatch) {
        const bytes = Number(blobMatch[1]);
        cell.classList.add("at-value-blob");
        const pill = document.createElement("span");
        pill.className = "at-blob-pill";
        pill.textContent = formatByteCount(bytes);
        pill.title = t("{count} bytes", { count: bytes });
        const downloadLink = cell.querySelector('a[href*="download="]');
        if (downloadLink) {
          downloadLink.replaceChildren(pill);
          cell.replaceChildren(downloadLink);
        } else {
          cell.replaceChildren(pill);
        }
        copyValue = rawTrim;
        if (cell.dataset.value === void 0) cell.dataset.value = valueForEdit;
      } else if (isStatusValue) {
        cell.classList.add("at-value-status");
        const badge = document.createElement("span");
        badge.className = "at-status-badge";
        badge.dataset.tone = statusTone(rawTrim);
        badge.textContent = rawTrim;
        cell.replaceChildren(badge);
        copyValue = rawTrim;
        if (cell.dataset.value === void 0) cell.dataset.value = valueForEdit;
      } else if (isJson && parsedJson !== null) {
        cell.classList.add("at-value-json");
        const source = document.createElement("span");
        source.className = "at-json-source";
        while (cell.firstChild) source.appendChild(cell.firstChild);
        const toggle = document.createElement("button");
        toggle.type = "button";
        toggle.className = "at-value-action at-json-toggle";
        toggle.textContent = "{ }";
        toggle.title = t("Expand JSON");
        toggle.setAttribute("aria-label", t("Expand JSON"));
        toggle.setAttribute("aria-expanded", "false");
        const pretty = document.createElement("pre");
        pretty.className = "at-json-pretty";
        pretty.textContent = JSON.stringify(parsedJson, null, 2);
        toggle.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
          const expanded = cell.classList.toggle("at-json-expanded");
          toggle.setAttribute("aria-expanded", expanded ? "true" : "false");
          const labelText = expanded ? t("Collapse JSON") : t("Expand JSON");
          toggle.title = labelText;
          toggle.setAttribute("aria-label", labelText);
        });
        cell.replaceChildren(source, toggle, pretty);
        copyValue = rawTrim;
        if (cell.dataset.value === void 0) cell.dataset.value = valueForEdit;
      } else {
        const truncatedLink = cell.querySelector(
          'a[data-onclick*="selectLoadText"], a[href*="text_length="]'
        );
        const lineCount = rawTrim.split("\n").length;
        const looksLikeUrlOrEmail = /^https?:\/\//i.test(rawTrim) || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawTrim);
        if (truncatedLink) {
          cell.classList.add("at-value-long", "at-value-truncated");
          const expand = document.createElement("button");
          expand.type = "button";
          expand.className = "at-value-action at-text-toggle";
          expand.textContent = t("More");
          expand.title = t("Show full value");
          expand.setAttribute("aria-label", t("Show full value"));
          expand.setAttribute("aria-expanded", "false");
          expand.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            expand.disabled = true;
            expand.textContent = t("Loading…");
            const url = new URL(location.href);
            url.searchParams.set("text_length", "");
            void fetch(url.href, { credentials: "same-origin" }).then((response) => response.ok ? response.text() : Promise.reject(new Error("HTTP " + response.status))).then((html) => {
              const doc = new DOMParser().parseFromString(html, "text/html");
              const fresh = cell.id ? doc.getElementById(cell.id) : null;
              const fullText = fresh ? (fresh.textContent || "").trim() : "";
              if (!fullText) throw new Error("full value unavailable");
              const copyChild = cell.querySelector(".at-copy-cell");
              cell.replaceChildren(document.createTextNode(fullText));
              if (copyChild) cell.appendChild(copyChild);
              cell.classList.remove("at-value-truncated", "at-value-long");
              cell.removeAttribute("data-at-copy-value");
              cell.dataset.atCopyValue = fullText;
              announce(t("Full value loaded"));
            }).catch(() => {
              expand.disabled = false;
              expand.textContent = t("More");
              announce(t("Could not load full value"));
            });
          });
          truncatedLink.replaceWith(expand);
          skipCopyCache = true;
        } else if (!looksLikeUrlOrEmail && !cell.querySelector("a, button") && (rawTrim.length > 64 || lineCount > 2)) {
          cell.classList.add("at-value-long");
          const textWrap = document.createElement("span");
          textWrap.className = "at-cell-text";
          while (cell.firstChild) textWrap.appendChild(cell.firstChild);
          const toggle = document.createElement("button");
          toggle.type = "button";
          toggle.className = "at-value-action at-text-toggle";
          toggle.textContent = t("More");
          toggle.title = t("Show full value");
          toggle.setAttribute("aria-label", t("Show full value"));
          toggle.setAttribute("aria-expanded", "false");
          toggle.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            const expanded = cell.classList.toggle("at-text-expanded");
            toggle.setAttribute("aria-expanded", expanded ? "true" : "false");
            toggle.textContent = expanded ? t("Less") : t("More");
            const labelText = expanded ? t("Show less") : t("Show full value");
            toggle.title = labelText;
            toggle.setAttribute("aria-label", labelText);
          });
          cell.replaceChildren(textWrap, toggle);
          copyValue = rawTrim;
          skipCopyCache = true;
          if (cell.dataset.value === void 0) cell.dataset.value = valueForEdit;
        }
      }
    }
    if (!skipCopyCache) cell.dataset.atCopyValue = copyValue;
    const copyButton = copyGlyphButton("at-cell-action at-copy-cell", t("Copy cell value"));
    copyButton.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      void copyText(cellCopyValue(cell)).then((ok) => {
        announce(ok ? t("Copied cell value") : t("Copy failed"));
      });
    });
    cell.appendChild(copyButton);
  }
  function rowDataCells(row) {
    return Array.from(row.children).filter(
      (cell) => cell instanceof HTMLTableCellElement && cell.id.startsWith("val[")
    );
  }
  function rowToTsv(row) {
    return rowDataCells(row).map((cell) => tsvCell(cellCopyValue(cell))).join("	");
  }
  function installDataGridControls(table, headerRow, rows, headerMeta, resultForm, hiddenColumns) {
    const firstRow = rows[0];
    if (!headerRow || !firstRow) return;
    const firstRowCells = Array.from(firstRow.children);
    const dataIndexes = [];
    firstRowCells.forEach((cell, index) => {
      if (cell instanceof HTMLTableCellElement && cell.id.startsWith("val[")) dataIndexes.push(index);
    });
    const headers = Array.from(headerRow.children);
    const colElements = [];
    const dataColumns = dataIndexes.map((childIndex, order) => ({
      childIndex,
      label: headerMeta[childIndex]?.label || headers[childIndex]?.textContent?.trim() || t("Column {number}", { number: order + 1 })
    }));
    const wrap = table.closest(".scrollable");
    const toolbar = document.createElement("div");
    toolbar.className = "at-data-toolbar";
    const hasRowSelection = Boolean(resultForm.querySelector('input[name="check[]"]'));
    let copySelected = null;
    if (hasRowSelection) {
      copySelected = document.createElement("button");
      copySelected.type = "button";
      copySelected.className = "at-copy-selected";
      copySelected.textContent = t("Copy selected as TSV");
      copySelected.title = t("Copy selected rows as tab-separated values");
      copySelected.disabled = true;
      const syncSelected = () => {
        if (copySelected) {
          copySelected.disabled = !resultForm.querySelector('input[name="check[]"]:checked');
        }
      };
      copySelected.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        const selectedRows = Array.from(
          resultForm.querySelectorAll('input[name="check[]"]:checked')
        ).map((input) => input.closest("tr")).filter((row) => Boolean(row));
        if (!selectedRows.length) return;
        const headerLabels = dataColumns.map((column) => tsvCell(column.label));
        const lines = [headerLabels.join("	"), ...selectedRows.map((row) => rowToTsv(row))];
        void copyText(lines.join("\n")).then((ok) => {
          announce(ok ? t("Copied selected rows as TSV") : t("Copy failed"));
        });
      });
      resultForm.addEventListener("change", syncSelected);
      toolbar.appendChild(copySelected);
    }
    if (dataColumns.length) {
      const details = document.createElement("details");
      details.className = "at-columns-menu";
      const summary = document.createElement("summary");
      summary.textContent = t("Columns");
      summary.title = t("Show or hide columns");
      const panel = document.createElement("div");
      panel.className = "at-columns-panel";
      for (const column of dataColumns) {
        const label = document.createElement("label");
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.checked = true;
        checkbox.value = String(column.childIndex);
        checkbox.setAttribute("aria-label", t("Show column {name}", { name: column.label }));
        checkbox.addEventListener("change", () => {
          const hide = !checkbox.checked;
          if (hide) hiddenColumns.add(column.childIndex);
          else hiddenColumns.delete(column.childIndex);
          headerRow.children[column.childIndex]?.classList.toggle("at-col-hidden", hide);
          colElements[column.childIndex]?.classList.toggle("at-col-hidden", hide);
          for (const row of rows) {
            row.children[column.childIndex]?.classList.toggle("at-col-hidden", hide);
          }
        });
        const text = document.createElement("span");
        text.textContent = column.label;
        label.append(checkbox, text);
        panel.appendChild(label);
      }
      details.append(summary, panel);
      toolbar.appendChild(details);
    }
    const spacer = document.createElement("span");
    spacer.className = "at-toolbar-spacer";
    toolbar.appendChild(spacer);
    if (wrap?.parentNode) wrap.parentNode.insertBefore(toolbar, wrap);
    else table.parentNode?.insertBefore(toolbar, table);
    const headerCells = Array.from(headerRow.children).filter(
      (cell) => cell instanceof HTMLTableCellElement
    );
    if (headerCells.length) {
      const colgroup = document.createElement("colgroup");
      const cols = headerCells.map(() => {
        const col = document.createElement("col");
        colgroup.appendChild(col);
        colElements.push(col);
        return col;
      });
      table.insertBefore(colgroup, table.firstChild);
      let widths = null;
      let tableWidth = 0;
      const ensureWidths = () => {
        if (widths) return;
        widths = headerCells.map((cell) => Math.max(48, Math.round(cell.getBoundingClientRect().width)));
        tableWidth = widths.reduce((sum, value) => sum + value, 0);
        table.style.tableLayout = "fixed";
        table.style.width = `${tableWidth}px`;
        cols.forEach((col, index) => {
          col.style.width = `${widths[index]}px`;
        });
      };
      const setColumnWidth = (index, nextWidth) => {
        ensureWidths();
        if (!widths) return;
        const width = Math.max(56, Math.round(nextWidth));
        const delta = width - widths[index];
        widths[index] = width;
        cols[index].style.width = `${width}px`;
        tableWidth += delta;
        table.style.width = `${Math.max(tableWidth, 160)}px`;
      };
      for (const [index, headerCell] of headerCells.entries()) {
        if (headerCell.classList.contains("check") || headerCell.classList.contains("at-row-actions-head")) continue;
        const resizer = document.createElement("span");
        resizer.className = "at-col-resizer";
        resizer.tabIndex = 0;
        resizer.setAttribute("role", "separator");
        resizer.setAttribute("aria-orientation", "vertical");
        resizer.setAttribute("aria-label", t("Resize column {name}", { name: headerMeta[index]?.label || String(index + 1) }));
        resizer.addEventListener("pointerdown", (event) => {
          if (event.button !== 0) return;
          event.preventDefault();
          event.stopPropagation();
          ensureWidths();
          const startX = event.clientX;
          const startWidth = widths?.[index] ?? headerCell.getBoundingClientRect().width;
          table.classList.add("at-resizing");
          const onMove = (moveEvent) => {
            setColumnWidth(index, startWidth + (moveEvent.clientX - startX));
          };
          const onUp = () => {
            table.classList.remove("at-resizing");
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onUp);
          };
          window.addEventListener("pointermove", onMove);
          window.addEventListener("pointerup", onUp);
        });
        resizer.addEventListener("keydown", (event) => {
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
          event.preventDefault();
          event.stopPropagation();
          ensureWidths();
          const currentWidth = widths?.[index] ?? headerCell.getBoundingClientRect().width;
          setColumnWidth(index, currentWidth + (event.key === "ArrowRight" ? 12 : -12));
        });
        headerCell.appendChild(resizer);
      }
    }
  }
  function prepareDataFilterForm(form) {
    form.classList.add("at-data-filter-form");
    const hiddenInputs = Array.from(
      form.querySelectorAll('input[type="hidden"]')
    );
    const valueInput = form.querySelector('input[name="where[0][val]"]');
    const columnSelect = form.querySelector('select[name="where[0][col]"]');
    const operatorSelect = form.querySelector('select[name="where[0][op]"]');
    const submitInput = form.querySelector('input[type="submit"]');
    const fieldsets = Array.from(form.querySelectorAll(":scope > fieldset"));
    const plainLegend = (fieldset, label) => {
      const legend = fieldset.querySelector(":scope > legend");
      if (!legend) return;
      legend.textContent = label;
    };
    const advancedFields = [];
    let columnsFieldset = null;
    let sortFieldset = null;
    let lengthFieldset = null;
    let limitFieldset = null;
    for (const fieldset of fieldsets) {
      const body = fieldset.querySelector(":scope > div");
      if (!body) continue;
      if (body.id === "fieldset-select") {
        fieldset.classList.add("at-filter-select");
        plainLegend(fieldset, t("Columns"));
        body.classList.remove("hidden");
        for (const row of Array.from(body.children)) {
          if (!(row instanceof HTMLElement)) continue;
          row.classList.add("at-filter-select-row");
          for (const node of Array.from(row.childNodes)) {
            if (node.nodeType === Node.TEXT_NODE && /^[()\s]*$/.test(node.nodeValue || "")) {
              node.remove();
            }
          }
        }
        columnsFieldset = fieldset;
      } else if (body.id === "fieldset-sort") {
        fieldset.classList.add("at-filter-sort");
        plainLegend(fieldset, t("Sort"));
        body.classList.remove("hidden");
        sortFieldset = fieldset;
      } else if (fieldset.querySelector('input[name="text_length"]')) {
        fieldset.classList.add("at-filter-length");
        lengthFieldset = fieldset;
      } else if (fieldset.querySelector('input[name="limit"]')) {
        fieldset.classList.add("at-filter-limit");
        limitFieldset = fieldset;
      }
    }
    if (limitFieldset) advancedFields.push(limitFieldset);
    if (lengthFieldset) advancedFields.push(lengthFieldset);
    if (columnsFieldset) advancedFields.push(columnsFieldset);
    if (sortFieldset) advancedFields.push(sortFieldset);
    if (valueInput) {
      stripAdminerEvents(valueInput);
      valueInput.classList.add("at-search-input");
      valueInput.placeholder = t("Search…");
      valueInput.setAttribute("aria-label", t("Search table"));
    }
    if (submitInput) {
      stripAdminerEvents(submitInput);
      submitInput.classList.add("at-search-submit");
      submitInput.value = t("Search");
      submitInput.setAttribute("aria-label", t("Search table"));
    }
    if (columnSelect) {
      stripAdminerEvents(columnSelect);
      const emptyColumn = columnSelect.querySelector('option[value=""]');
      if (emptyColumn) emptyColumn.textContent = t("All columns");
    }
    if (operatorSelect) {
      stripAdminerEvents(operatorSelect);
      if (!valueInput?.value.trim() && (!columnSelect || columnSelect.value === "")) {
        const like = Array.from(operatorSelect.options).find((option) => option.value === "LIKE %%");
        if (like) operatorSelect.value = "LIKE %%";
      }
    }
    const morePanel = document.createElement("div");
    morePanel.className = "at-filter-more";
    morePanel.hidden = true;
    if (columnSelect || operatorSelect) {
      const pair = document.createElement("div");
      pair.className = "at-filter-pair";
      const addField = (labelText, control) => {
        const label = document.createElement("label");
        label.className = "at-filter-field";
        const caption = document.createElement("span");
        caption.textContent = labelText;
        label.append(caption, control);
        pair.appendChild(label);
      };
      if (columnSelect) addField(t("Column"), columnSelect);
      if (operatorSelect) addField(t("Operator"), operatorSelect);
      morePanel.appendChild(pair);
    }
    for (const fieldset of advancedFields) morePanel.appendChild(fieldset);
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "at-filter-more-toggle";
    toggle.textContent = t("Advanced");
    toggle.setAttribute("aria-expanded", "false");
    toggle.setAttribute("aria-label", t("Advanced table filters"));
    toggle.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      const open = morePanel.hidden;
      morePanel.hidden = !open;
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
      toggle.classList.toggle("active", open);
      form.classList.toggle("at-filters-open", open);
    });
    const hiddenWrap = document.createElement("div");
    hiddenWrap.hidden = true;
    for (const input of hiddenInputs) hiddenWrap.appendChild(input);
    form.replaceChildren(hiddenWrap);
    if (valueInput) form.appendChild(valueInput);
    if (submitInput) {
      form.appendChild(submitInput);
    } else {
      const fallback = document.createElement("input");
      fallback.type = "submit";
      fallback.className = "at-search-submit";
      fallback.value = t("Search");
      form.appendChild(fallback);
    }
    form.appendChild(toggle);
    form.appendChild(morePanel);
    return valueInput;
  }
  function prepareDataPage(filterForm, resultForm, queryLine, navigate, addRowButton, breadcrumb) {
    const workspace = document.createElement("div");
    workspace.className = "at-data-workspace";
    resultForm.parentNode?.insertBefore(workspace, resultForm);
    const searchValue = prepareDataFilterForm(filterForm);
    if (addRowButton) addRowButton.classList.add("at-data-add-row");
    if (breadcrumb) {
      const trail = document.createElement("span");
      trail.className = "at-breadcrumb-trail";
      while (breadcrumb.firstChild) trail.appendChild(breadcrumb.firstChild);
      breadcrumb.appendChild(trail);
      breadcrumb.appendChild(filterForm);
      breadcrumb.classList.add("at-data-breadcrumb");
      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = "at-table-search-toggle";
      toggle.title = t("Search table");
      toggle.setAttribute("aria-label", t("Search table"));
      toggle.setAttribute("aria-expanded", "false");
      toggle.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        const open = !breadcrumb.classList.contains("at-search-open");
        breadcrumb.classList.toggle("at-search-open", open);
        toggle.setAttribute("aria-expanded", open ? "true" : "false");
        if (open) {
          requestAnimationFrame(() => {
            searchValue?.focus();
            searchValue?.select();
          });
        }
      });
      searchValue?.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
          breadcrumb.classList.remove("at-search-open");
          toggle.setAttribute("aria-expanded", "false");
        }
      });
      breadcrumb.appendChild(toggle);
      if (addRowButton) breadcrumb.appendChild(addRowButton);
    } else {
      if (addRowButton) filterForm.appendChild(addRowButton);
      resultForm.parentNode?.insertBefore(filterForm, workspace);
    }
    queryLine?.remove();
    resultForm.classList.add("at-result-form");
    workspace.appendChild(resultForm);
    const loadMoreLink = resultForm.querySelector("a.loadmore");
    const loadMoreHref = loadMoreLink?.getAttribute("href") || "";
    for (const link of Array.from(resultForm.querySelectorAll("a.loadmore"))) {
      const paragraph = link.closest("p");
      if (paragraph) paragraph.remove();
      else link.remove();
    }
    for (const paragraph of Array.from(resultForm.querySelectorAll("p"))) {
      if (!paragraph.querySelector('a[href="#import"]')) continue;
      for (const hidden of Array.from(paragraph.querySelectorAll('input[type="hidden"]'))) {
        resultForm.appendChild(hidden);
      }
      paragraph.remove();
    }
    let footer = resultForm.querySelector(".footer");
    let parsedTotalRows = null;
    let exportFieldset = null;
    if (footer) {
      const wholeResult = footer.querySelector('input[name="all"]')?.closest("label");
      const totalMatch = (wholeResult?.textContent || "").match(/([0-9][0-9,]*)\s+rows?/i);
      if (totalMatch) {
        const parsed = Number(totalMatch[1].replace(/,/g, ""));
        if (Number.isFinite(parsed)) parsedTotalRows = parsed;
      }
    }
    if (footer) {
      const allInput = footer.querySelector('input[name="all"]');
      const saveInput = footer.querySelector("#save");
      let kept = 0;
      let keptFieldset = null;
      for (const fieldset of Array.from(footer.querySelectorAll("fieldset"))) {
        if (fieldset.querySelector(
          'input[name="edit"], input[name="clone"], input[name="delete"]'
        )) {
          kept++;
          keptFieldset = fieldset;
        } else if (fieldset.querySelector('input[name="export"]')) {
          exportFieldset = fieldset;
        } else {
          fieldset.remove();
        }
      }
      if (exportFieldset) {
        exportFieldset.classList.add("at-data-export");
        const legend = exportFieldset.querySelector("legend");
        const exportCount = legend?.querySelector("#selected2") || null;
        if (legend) {
          legend.classList.add("at-data-export-legend");
          const title = document.createElement("span");
          title.className = "at-data-export-title";
          title.textContent = t("Export");
          legend.replaceChildren(title);
          if (exportCount) {
            legend.append(document.createTextNode(" "));
            legend.appendChild(exportCount);
          }
        }
        const exportControls = exportFieldset.querySelector(":scope > div");
        if (exportControls) {
          exportControls.classList.add("at-data-export-controls");
          exportControls.classList.remove("hidden");
          exportControls.hidden = false;
          for (const input of Array.from(exportControls.querySelectorAll('input[type="submit"][name="export"]'))) {
            input.title = t("Export selected rows");
          }
        }
      }
      if (kept) {
        footer.classList.add("at-result-footer");
        if (allInput) {
          allInput.hidden = true;
          allInput.classList.add("at-native-hidden");
          resultForm.appendChild(allInput);
        }
        if (keptFieldset) {
          const legend = keptFieldset.querySelector("legend");
          if (legend?.firstChild?.nodeType === Node.TEXT_NODE) {
            legend.firstChild.nodeValue = (legend.firstChild.nodeValue || "").replace(
              "Selected",
              "Selected rows"
            );
          }
          for (const action of Array.from(
            keptFieldset.querySelectorAll(
              'input[type="submit"][name="edit"], input[type="submit"][name="clone"], input[type="submit"][name="delete"]'
            )
          )) {
            const name = action.name || "row";
            const label = name === "edit" ? t("Edit") : name === "clone" ? t("Clone") : name === "delete" ? t("Delete") : name;
            action.title = `${label} — ${t("Selected rows")}`;
          }
          const selectedCount = keptFieldset.querySelector("#selected");
          if (selectedCount) {
            const footerEl = footer;
            const exportSelectedCount = exportFieldset?.querySelector("#selected2") || null;
            const syncSelectedVisibility = () => {
              const label = (selectedCount.textContent || "").trim();
              const hasSelection = Boolean(label) && label !== "(0)" && label !== "0";
              keptFieldset.hidden = !hasSelection;
              footerEl.hidden = !hasSelection;
              if (exportSelectedCount && (exportSelectedCount.textContent || "").trim() !== label) {
                exportSelectedCount.textContent = label;
              }
            };
            syncSelectedVisibility();
            const observer = new MutationObserver(syncSelectedVisibility);
            observer.observe(selectedCount, { childList: true, characterData: true, subtree: true });
          }
        }
        if (saveInput) {
          saveInput.classList.add("at-native-hidden");
          saveInput.value = t("Save changes");
          saveInput.hidden = true;
          saveInput.tabIndex = -1;
          resultForm.appendChild(saveInput);
        }
      } else {
        footer.remove();
        footer = null;
        for (const checkbox of Array.from(
          resultForm.querySelectorAll('input[name="check[]"], input#all-page')
        )) {
          checkbox.remove();
        }
      }
    }
    const table = resultForm.querySelector("#table");
    if (!table || !table.querySelector('tbody td[id^="val["]')) {
      const message = resultForm.querySelector(".message");
      if (message) {
        message.classList.add("at-data-empty");
        if (/^No rows\.?$/i.test((message.textContent || "").trim())) {
          message.textContent = t("No rows in this table.");
        }
      }
      return null;
    }
    table.classList.add("at-data-grid");
    const hasRowSelection = Boolean(resultForm.querySelector('input[name="check[]"]'));
    table.dataset.atHasCheck = hasRowSelection ? "1" : "0";
    if (!hasRowSelection) table.classList.add("at-no-check");
    const wrap = table.closest(".scrollable");
    wrap?.classList.add("at-data-grid-wrap");
    const headerRow = table.querySelector("thead tr");
    const headerMeta = readDataColumnMeta(headerRow);
    const hiddenColumns = /* @__PURE__ */ new Set();
    const rows = Array.from(table.querySelectorAll("tbody tr"));
    const decorateDataRow = (row) => {
      if (row.dataset.atDecorated === "1") return;
      row.dataset.atDecorated = "1";
      if (!hasRowSelection) {
        for (const input of Array.from(
          row.querySelectorAll('input[name="check[]"], input#all-page')
        )) {
          input.remove();
        }
      }
      const checkboxCell = row.querySelector("td:first-child");
      if (checkboxCell) checkboxCell.classList.add("at-check-cell");
      const edit = row.querySelector("a.edit");
      const href = edit?.getAttribute("href") || "";
      let firstData = true;
      const cells = Array.from(row.children);
      for (const [childIndex, cell] of cells.entries()) {
        if (!(cell instanceof HTMLTableCellElement)) continue;
        if (!cell.id.startsWith("val[")) continue;
        cell.classList.add("at-data-cell");
        if (hiddenColumns.has(childIndex)) cell.classList.add("at-col-hidden");
        if (firstData) {
          cell.classList.add("at-sticky-first");
          firstData = false;
        }
        if (href) {
          cell.setAttribute("data-at-edit-href", href);
          cell.tabIndex = 0;
          syncEditHint(cell);
        } else {
          cell.removeAttribute("title");
          cell.removeAttribute("data-at-edit-href");
          cell.removeAttribute("tabindex");
        }
        enhanceDataCell(cell, headerMeta[childIndex]);
      }
      const actionCell = document.createElement("td");
      actionCell.className = "at-row-actions";
      const copyRow = copyGlyphButton("at-copy-row", t("Copy row as TSV"));
      copyRow.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        void copyText(rowToTsv(row)).then((ok) => {
          announce(ok ? t("Copied row as TSV") : t("Copy failed"));
        });
      });
      actionCell.appendChild(copyRow);
      row.appendChild(actionCell);
    };
    rows.forEach((row) => decorateDataRow(row));
    if (headerRow && rows[0]) {
      const headerCells = Array.from(headerRow.children);
      const dataCells = Array.from(rows[0].children);
      headerCells.forEach((headerCell, index) => {
        if (!(headerCell instanceof HTMLElement)) return;
        const dataCell = dataCells[index];
        if (dataCell instanceof HTMLElement) {
          for (const cls of ["number", "date", "datetime"]) {
            if (dataCell.classList.contains(cls)) headerCell.classList.add(cls);
          }
        }
      });
      const actionHead = document.createElement("th");
      actionHead.className = "at-row-actions-head";
      actionHead.scope = "col";
      actionHead.setAttribute("aria-label", t("Row actions"));
      headerRow.appendChild(actionHead);
      const firstDataIndex = dataCells.findIndex(
        (cell) => cell instanceof HTMLTableCellElement && cell.id.startsWith("val[")
      );
      const firstHeader = firstDataIndex >= 0 ? headerRow.children[firstDataIndex] : null;
      if (firstHeader instanceof HTMLElement) firstHeader.classList.add("at-sticky-first");
    }
    installDataGridControls(table, headerRow, rows, headerMeta, resultForm, hiddenColumns);
    setupDataCellNavigation(table, resultForm, navigate);
    const totalRows = Math.max(parsedTotalRows ?? rows.length, rows.length);
    let nextPageUrl = null;
    if (loadMoreHref) {
      try {
        const loadUrl = new URL(loadMoreHref, location.href);
        if (!loadUrl.searchParams.has("page")) loadUrl.searchParams.set("page", "1");
        nextPageUrl = loadUrl.href;
      } catch {
        nextPageUrl = null;
      }
    }
    let ensurePromise = null;
    const ensureRows = (needed) => {
      const target = Math.min(needed, totalRows);
      if (rows.length >= target || !nextPageUrl) return Promise.resolve(rows.length);
      if (ensurePromise) return ensurePromise.then(() => ensureRows(needed));
      const run = async () => {
        while (rows.length < Math.min(needed, totalRows) && nextPageUrl) {
          const currentUrl = nextPageUrl;
          const url = new URL(currentUrl, location.href);
          const page = Number(url.searchParams.get("page") || "1");
          const following = new URL(url.href);
          following.searchParams.set("page", String(page + 1));
          const fetched = await fetchPage(currentUrl);
          if (!fetched.ok || !fetched.html) {
            nextPageUrl = null;
            break;
          }
          const doc = new DOMParser().parseFromString(fetched.html, "text/html");
          const fetchedRows = Array.from(doc.querySelectorAll("#table tbody tr"));
          if (!fetchedRows.length) {
            nextPageUrl = null;
            break;
          }
          const tbody = table.tBodies[0];
          for (const sourceRow of fetchedRows) {
            const row = document.importNode(sourceRow, true);
            row.hidden = true;
            tbody?.appendChild(row);
            decorateDataRow(row);
            rows.push(row);
          }
          nextPageUrl = rows.length >= totalRows ? null : following.href;
        }
        return rows.length;
      };
      ensurePromise = run().finally(() => {
        ensurePromise = null;
      });
      return ensurePromise;
    };
    const paginationHost = document.createElement("div");
    paginationHost.className = "at-pagination-host";
    if (footer && footer.parentNode === resultForm) {
      resultForm.insertBefore(paginationHost, footer);
    } else {
      resultForm.appendChild(paginationHost);
    }
    return { resultForm, rows, totalRows, ensureRows, paginationHost };
  }
  function prepareDataErrorPage(filterForm, queryLine, content) {
    const workspace = document.createElement("div");
    workspace.className = "at-data-error-workspace";
    filterForm.replaceWith(workspace);
    queryLine?.remove();
    for (const child of Array.from(content.children)) {
      if (!(child instanceof HTMLElement) || child === workspace) continue;
      if (child.classList.contains("error") || child.classList.contains("message")) {
        workspace.appendChild(child);
      }
    }
  }
  function prepareTablePage(content, breadcrumb, navigate) {
    const actionBar = directChildren(content, "p.links")[0] || null;
    if (!actionBar) return null;
    const links = Array.from(actionBar.querySelectorAll(":scope > a"));
    if (!links.length) return null;
    let selectLink = null;
    let structureLink = null;
    let addRowLink = null;
    for (const link of links) {
      const href = link.getAttribute("href") || "";
      if (!selectLink && /[?&]select=/.test(href)) selectLink = link;
      else if (!structureLink && /[?&]table=/.test(href)) structureLink = link;
      else if (!addRowLink && /[?&]edit=/.test(href)) addRowLink = link;
    }
    if (!selectLink && !structureLink) return null;
    const addRowHref = addRowLink?.getAttribute("href") || "";
    const addRowButton = addRowHref ? createActionRowButton(addRowHref) : null;
    const heading = directChildren(content, "h2")[0] || null;
    heading?.remove();
    actionBar.remove();
    const structurePage = prepareStructurePage(content);
    if (structurePage) {
      if (addRowButton) breadcrumb?.appendChild(addRowButton);
      return { kind: "structure", dataPage: null, structurePage };
    }
    let filterForm = null;
    let resultForm = null;
    let queryLine = null;
    for (const child of Array.from(content.children)) {
      if (!(child instanceof HTMLElement)) continue;
      if (child.tagName === "FORM" && child.id === "form") {
        filterForm = child;
      } else if (child.tagName === "P" && child.querySelector(":scope > code.sql")) {
        queryLine = child;
      } else if (child.tagName === "FORM" && (child.getAttribute("method") || "").toLowerCase() === "post" && (child.querySelector("#table") || child.querySelector(".footer") || child.querySelector(".message"))) {
        resultForm = child;
      }
    }
    if (filterForm && resultForm) {
      const dataPage = prepareDataPage(
        filterForm,
        resultForm,
        queryLine,
        navigate,
        addRowButton,
        breadcrumb
      );
      return { kind: "data", dataPage, structurePage: null };
    }
    if (filterForm) {
      for (const action of Array.from(breadcrumb?.querySelectorAll(".at-breadcrumb-add-row") || [])) {
        action.remove();
      }
      prepareDataErrorPage(filterForm, queryLine, content);
      return { kind: "data", dataPage: null, structurePage: null };
    }
    return { kind: "generic", dataPage: null, structurePage: null };
  }
  function prepareEditFormPage(content) {
    const form = content.querySelector('form#form[method="post"]');
    if (!form || !form.querySelector("table.layout") || !form.querySelector('input[name="save"]')) {
      return false;
    }
    if (form.querySelector('input[name^="fields["][name$="][field]"]')) return false;
    form.classList.add("at-edit-form");
    for (const h2 of directChildren(content, "h2")) h2.remove();
    for (const select of Array.from(form.querySelectorAll("table.layout select"))) {
      for (const option of Array.from(select.options)) {
        if (option.value === "" && !(option.textContent || "").trim()) {
          option.textContent = t("Value");
          break;
        }
      }
    }
    return true;
  }
  function prepareCreateTable(content) {
    const params = new URLSearchParams(location.search);
    if (params.has("table") || !params.has("create")) return;
    const isNewTable = params.get("create") === "";
    const form = content.querySelector("form#form") || document.getElementById("form");
    if (!(form instanceof HTMLFormElement) || form.dataset.atCreateReady === "1") return;
    if (!form.querySelector('input[name^="fields["][name$="][field]"]')) return;
    form.dataset.atCreateReady = "1";
    form.classList.add("at-create-form");
    for (const h2 of directChildren(content, "h2")) h2.remove();
    const submitRow = Array.from(form.children).find(
      (child) => child instanceof HTMLParagraphElement && Boolean(child.querySelector('input[type="submit"]')) && !child.querySelector('input[name="name"]')
    );
    if (submitRow) form.appendChild(submitRow);
    const engine = form.querySelector('select[name="Engine"]');
    if (engine) {
      const innodb = Array.from(engine.options).find((option) => {
        const value = (option.value || "").trim().toLowerCase();
        const text = (option.textContent || "").trim().toLowerCase();
        return value === "innodb" || text === "innodb" || text.startsWith("innodb ");
      });
      if (innodb) {
        innodb.value = "InnoDB";
        innodb.textContent = t("InnoDB (MySQL default)");
      }
      const selected = Array.from(engine.options).some((option) => option.value === engine.value);
      if (innodb && (!engine.value || !selected)) engine.value = "InnoDB";
    }
    if (!isNewTable) return;
    const hint = document.createElement("p");
    hint.className = "at-create-hint";
    hint.textContent = t(
      "InnoDB is selected by default (MySQL-compatible storage engine). A_I selects the auto-increment column. Add at least one column before saving."
    );
    form.insertBefore(hint, form.firstChild);
    const error = document.createElement("p");
    error.id = "at-create-column-error";
    error.className = "at-create-error";
    error.setAttribute("role", "alert");
    error.hidden = true;
    form.insertBefore(error, hint.nextSibling);
    form.addEventListener(
      "submit",
      (event) => {
        if (engine && !engine.value) engine.value = "InnoDB";
        const inputs = Array.from(
          form.querySelectorAll('input[name^="fields["][name$="][field]"]')
        );
        const hasColumn = inputs.some((input) => input.value.trim() !== "");
        if (!hasColumn) {
          event.preventDefault();
          event.stopImmediatePropagation();
          error.textContent = t("Add at least one column name before saving the table.");
          error.hidden = false;
          inputs[0]?.focus();
        }
      },
      true
    );
  }
  function prepareImportPage(content) {
    const params = new URLSearchParams(location.search);
    if (!params.has("import")) return;
    const form = content.querySelector('form[enctype="multipart/form-data"]') || content.querySelector('input[name="sql_file[]"]')?.closest("form") || null;
    if (!(form instanceof HTMLFormElement)) return;
    form.classList.add("at-import-form");
    for (const h2 of directChildren(content, "h2")) h2.remove();
    for (const fieldset of Array.from(form.querySelectorAll(":scope > fieldset"))) {
      if (fieldset.querySelector('input[name="webfile"]')) fieldset.remove();
    }
    const execute = form.querySelector(
      'input[type="submit"][value="Execute"]'
    );
    if (execute && !form.querySelector(":scope > .at-import-actions input[value='Execute']")) {
      const actions = document.createElement("p");
      actions.className = "at-form-actions at-import-actions";
      actions.appendChild(execute);
      form.appendChild(actions);
    }
    const children = Array.from(content.children).filter(
      (child) => child instanceof HTMLElement
    );
    if (children.some((child) => child.classList.contains("error"))) {
      for (const message of children) {
        if (message.classList.contains("message")) message.remove();
      }
    }
    for (const pre of children) {
      if (pre.tagName !== "PRE" || !pre.id.startsWith("sql-") || pre.dataset.atQueryReady === "1") {
        continue;
      }
      pre.dataset.atQueryReady = "1";
      const wrapper = document.createElement("div");
      wrapper.className = "at-query-block";
      pre.parentNode?.insertBefore(wrapper, pre);
      wrapper.appendChild(pre);
      const toolbar = document.createElement("div");
      toolbar.className = "at-query-toolbar";
      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = "at-query-expand";
      toggle.textContent = t("Expand full query");
      toggle.setAttribute("aria-expanded", "false");
      toggle.addEventListener("click", () => {
        const expanded = wrapper.classList.toggle("expanded");
        toggle.setAttribute("aria-expanded", expanded ? "true" : "false");
        toggle.textContent = expanded ? t("Collapse query") : t("Expand full query");
      });
      toolbar.appendChild(toggle);
      wrapper.appendChild(toolbar);
    }
  }
  function prepareLoginForm(content) {
    const form = content.querySelector("form#login") || content.querySelector(
      'form:has(input[name="auth[username]"]), form:has(input[name="auth[password]"])'
    ) || content.querySelector("form[method='post']");
    if (!form) return;
    const errorEl = content.querySelector(".error, .message");
    if (errorEl) {
      errorEl.setAttribute("role", "alert");
      if (!errorEl.id) errorEl.id = "at-login-error";
    } else if (form.querySelector(".error")) {
      const inlineError = form.querySelector(".error");
      inlineError?.setAttribute("role", "alert");
    }
    const errorId = errorEl?.id || "";
    const password = form.querySelector(
      'input[name="auth[password]"], input[type="password"]'
    );
    if (password) {
      const wrapper = document.createElement("div");
      wrapper.className = "at-password-field";
      password.parentNode?.insertBefore(wrapper, password);
      wrapper.appendChild(password);
      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = "at-password-toggle";
      toggle.textContent = t("Show");
      toggle.title = t("Show password");
      toggle.setAttribute("aria-label", t("Show password"));
      toggle.setAttribute("aria-pressed", "false");
      toggle.addEventListener("click", (event) => {
        event.preventDefault();
        const showing = password.type === "text";
        password.type = showing ? "password" : "text";
        const label = showing ? t("Show password") : t("Hide password");
        toggle.textContent = showing ? t("Show") : t("Hide");
        toggle.title = label;
        toggle.setAttribute("aria-label", label);
        toggle.setAttribute("aria-pressed", showing ? "false" : "true");
        password.focus();
      });
      wrapper.appendChild(toggle);
      const capsHint = document.createElement("div");
      capsHint.className = "at-capslock-hint";
      capsHint.setAttribute("role", "status");
      capsHint.setAttribute("aria-live", "polite");
      capsHint.hidden = true;
      capsHint.textContent = t("Caps Lock is on");
      wrapper.parentNode?.insertBefore(capsHint, wrapper.nextSibling);
      const syncCaps = (event) => {
        const caps = typeof event.getModifierState === "function" && event.getModifierState("CapsLock");
        capsHint.hidden = !caps;
      };
      password.addEventListener("keydown", syncCaps);
      password.addEventListener("keyup", syncCaps);
      password.addEventListener("blur", () => {
        capsHint.hidden = true;
      });
    }
    for (const field of Array.from(
      form.querySelectorAll("input, select, textarea")
    )) {
      if (field.type === "hidden" || field.type === "submit") continue;
      if (!field.hasAttribute("aria-label") && !field.hasAttribute("aria-labelledby")) {
        const label = field.closest("label");
        if (label) {
          if (!field.id) field.id = `at-login-field-${Math.random().toString(36).slice(2, 8)}`;
          const span = label.querySelector("span");
          if (span && !span.id) span.id = `${field.id}-label`;
          if (span) field.setAttribute("aria-labelledby", span.id);
        } else if (field.name) {
          field.setAttribute("aria-label", field.name.replace(/^auth\[|\]$/g, ""));
        }
      }
      if (errorId) {
        const described = (field.getAttribute("aria-describedby") || "").split(/\s+/).filter(Boolean);
        if (!described.includes(errorId)) {
          described.push(errorId);
          field.setAttribute("aria-describedby", described.join(" "));
        }
      }
    }
  }
  function prepareSqlPage(content) {
    const params = new URLSearchParams(location.search);
    if (!params.has("sql") || params.has("import")) return;
    const forms = directChildren(content, "form");
    const form = forms.find(
      (candidate) => candidate.method === "post" && Boolean(candidate.querySelector(".sqlarea, textarea[name='query']"))
    );
    for (const pre of directChildren(content, "pre")) {
      if (pre.id.startsWith("sql-")) pre.classList.add("at-result-query");
    }
    for (const resultForm of forms) {
      if (resultForm === form) continue;
      if (resultForm.querySelector(":scope > p.sql-footer")) {
        resultForm.classList.add("at-sql-result-form");
      }
    }
    if (!form) return;
    form.classList.add("at-sql-form", "at-edit-form");
    for (const fieldset of Array.from(directChildren(form, "fieldset"))) {
      const legend = (fieldset.querySelector(":scope > legend")?.textContent || "").trim();
      if (/^history$/i.test(legend)) {
        if (isSectionHidden("sql-history")) fieldset.remove();
        else fieldset.classList.add("at-form-section", "at-sql-history");
        continue;
      }
      fieldset.classList.add("at-form-section");
    }
    const editorRow = directChildren(form, "p").find(
      (child) => Boolean(child.querySelector(".sqlarea"))
    );
    editorRow?.classList.add("at-sql-editor");
    const queryInput = form.querySelector('textarea[name="query"]');
    if (queryInput) {
      queryInput.classList.add("at-sql-input");
      queryInput.placeholder = t("Enter SQL command…");
      queryInput.setAttribute("aria-label", t("SQL command"));
      if (queryInput.dataset.atSqlInput !== "1") {
        queryInput.dataset.atSqlInput = "1";
        queryInput.addEventListener("keydown", (event) => {
          if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
            event.preventDefault();
            if (typeof form.requestSubmit === "function") form.requestSubmit();
            else form.submit();
          }
        });
      }
    }
    const actionRow = directChildren(form, "p").find(
      (child) => Boolean(child.querySelector('input[type="submit"]'))
    );
    if (actionRow) {
      actionRow.classList.add("at-sql-actions", "at-form-actions");
      form.appendChild(actionRow);
    }
  }
  function prepareExportPage(content) {
    const params = new URLSearchParams(location.search);
    if (!params.has("dump") && !params.has("export")) return;
    const form = directChildren(content, "form").find(
      (candidate) => candidate.method === "post" && Boolean(
        candidate.querySelector(
          'select[name="format"], select[name="data_style"], input[name="format"], input[name="output"]'
        )
      )
    );
    if (!form) return;
    form.classList.add("at-export-form", "at-edit-form");
    const layout = form.querySelector(":scope > table.layout");
    layout?.classList.add("at-export-layout");
    for (const table of Array.from(form.querySelectorAll(":scope > table"))) {
      if (table === layout) continue;
      table.classList.add("at-export-tables");
    }
    const normalizeRows = () => {
      for (const span of Array.from(form.querySelectorAll('span[id^="Rows-"]'))) {
        const text = formatRowCount(span.textContent);
        if (text && span.textContent !== text) span.textContent = text;
      }
    };
    normalizeRows();
    if (form.dataset.atRowsObserved !== "1") {
      form.dataset.atRowsObserved = "1";
      const observer = new MutationObserver(() => normalizeRows());
      observer.observe(form, { childList: true, subtree: true, characterData: true });
    }
    const actionRow = directChildren(form, "p").find(
      (child) => Boolean(child.querySelector('input[type="submit"]'))
    );
    if (actionRow) {
      actionRow.classList.add("at-export-actions", "at-form-actions");
      form.appendChild(actionRow);
    }
  }
  function prepareGenericForms(content) {
    for (const form of directChildren(content, "form")) {
      const privilegesForm = Boolean(
        form.querySelector('input[name="user"]') && form.querySelector('input[name="host"]')
      );
      if (form.method !== "post" && !privilegesForm) continue;
      if (form.id === "jump-form" || form.classList.contains("at-edit-form") || form.classList.contains("at-create-form") || form.classList.contains("at-import-form") || form.classList.contains("at-sql-form") || form.classList.contains("at-export-form")) {
        continue;
      }
      if (!form.querySelector("input, select, textarea, button")) continue;
      form.classList.add("at-generic-form", "at-edit-form");
      if (privilegesForm) form.classList.add("at-privileges-form");
      if (form.querySelector(":scope > p.sql-footer")) form.classList.add("at-sql-result-form");
      for (const fieldset of directChildren(form, "fieldset")) {
        fieldset.classList.add("at-form-section");
      }
      const resultFooter = directChildren(form, "p").find(
        (child) => child.classList.contains("sql-footer")
      );
      if (resultFooter) {
        resultFooter.classList.add("at-result-footer");
        for (const node of Array.from(resultFooter.childNodes)) {
          if (node.nodeType === Node.TEXT_NODE && (node.nodeValue || "").trim() === ",") {
            node.remove();
          }
        }
      }
      for (const paragraph of directChildren(form, "p")) {
        if (paragraph.querySelector(".sqlarea")) paragraph.classList.add("at-code-row");
      }
      const controlSelector = privilegesForm ? ':scope > input[type="submit"], :scope > button[type="submit"], :scope > p > input[type="submit"], :scope > p > button[type="submit"], :scope > table input[type="submit"]' : ':scope > input[type="submit"], :scope > button[type="submit"], :scope > p > input[type="submit"], :scope > p > button[type="submit"]';
      const controls = Array.from(
        form.querySelectorAll(controlSelector)
      ).filter(
        (control) => !control.hidden && !control.closest("fieldset") && !control.closest(".scrollable") && (!control.closest("table") || privilegesForm)
      );
      const unique = /* @__PURE__ */ new Map();
      for (const control of controls) {
        const name = control.getAttribute("name") || "";
        const value = control instanceof HTMLInputElement ? control.value : (control.textContent || "").trim();
        const key = `${control.tagName}:${name}:${value}`;
        const previous = unique.get(key);
        if (previous) previous.remove();
        unique.set(key, control);
      }
      const actionControls = Array.from(unique.values());
      if (actionControls.length) {
        const actions = document.createElement("p");
        actions.className = "at-form-actions at-generic-actions";
        for (const control of actionControls) actions.appendChild(control);
        form.appendChild(actions);
      }
      const foreignTable = Array.from(form.querySelectorAll("table")).find(
        (table) => Boolean(table.querySelector('select[name^="source["], select[name^="target["]'))
      );
      foreignTable?.classList.add("at-foreign-grid");
      for (const child of Array.from(form.children)) {
        if (child instanceof HTMLDivElement && child.classList.contains("scrollable")) {
          child.classList.add("at-form-table-wrap");
        } else if (child instanceof HTMLTableElement && !child.classList.contains("layout")) {
          child.classList.add("at-form-table");
          const wrapper = document.createElement("div");
          wrapper.className = "scrollable at-form-table-wrap";
          child.parentNode?.insertBefore(wrapper, child);
          wrapper.appendChild(child);
        }
      }
      for (const paragraph of directChildren(form, "p")) {
        if (paragraph.classList.contains("at-form-actions") || paragraph.classList.contains("at-code-row") || paragraph.classList.contains("at-result-footer")) {
          continue;
        }
        if (paragraph.querySelector(
          "input:not([type='hidden']), select, textarea, button, label, table, pre, .sqlarea"
        )) {
          continue;
        }
        const text = (paragraph.textContent || "").trim();
        const staleNoscript = Boolean(
          paragraph.querySelector(":scope > noscript") && !paragraph.querySelector("a")
        );
        if (text === "" || staleNoscript) {
          for (const hidden of Array.from(
            paragraph.querySelectorAll('input[type="hidden"]')
          )) {
            form.appendChild(hidden);
          }
          paragraph.remove();
          continue;
        }
        paragraph.classList.add("at-form-note");
      }
    }
  }
  function prepareSchemaPage(content) {
    const schema = content.querySelector(":scope > #schema");
    if (!schema) return;
    const wrapper = document.createElement("div");
    wrapper.className = "at-schema-workspace";
    schema.parentNode?.insertBefore(wrapper, schema);
    wrapper.appendChild(schema);
    for (const child of Array.from(content.children)) {
      if (child instanceof HTMLElement && child.matches("p.links")) wrapper.appendChild(child);
    }
  }
  function prepareModel(navigate) {
    const content = document.getElementById("content");
    const foot = document.getElementById("foot");
    const menu = document.getElementById("menu");
    if (!(content instanceof HTMLElement) || !foot || !menu) return null;
    const forms = Array.from(foot.querySelectorAll("form"));
    const dbForm = forms.find((form) => form.querySelector('select[name="db"]')) || null;
    const dbSelect = dbForm?.querySelector('select[name="db"]') || null;
    const langForm = forms.find((form) => form.querySelector('select[name="lang"]')) || null;
    const logoutForm = foot.querySelector(".logout")?.closest("form") || forms.find((form) => form.querySelector("#logout")) || null;
    const username = (foot.querySelector(".logout span")?.textContent || "").trim() || "";
    let adminerVersion = "";
    const versionSpan = foot.querySelector(".version");
    if (versionSpan) {
      adminerVersion = Array.from(versionSpan.childNodes).filter((node) => node.nodeType === Node.TEXT_NODE).map((node) => node.nodeValue || "").join(" ").trim();
      if (!adminerVersion) adminerVersion = (versionSpan.textContent || "").trim();
    }
    const donationHref = foot.querySelector("#donation")?.getAttribute("href") || "";
    const tables = foot.querySelector("#tables");
    const jumpSearch = content.querySelector("#jump");
    jumpSearch?.remove();
    const actionsEl = menu.querySelector("p.links");
    const actions = extractActionLinks(actionsEl);
    const logins = document.getElementById("logins");
    const hasNavigation = Boolean(
      dbForm || tables || actions.length || logoutForm || logins?.querySelector("a")
    );
    const loginForm = content.querySelector(
      'form input[name="auth[username]"], form input[name="auth[password]"]'
    );
    const loginPage = Boolean(loginForm) || !hasNavigation;
    if (loginPage) prepareLoginForm(content);
    const breadcrumb = content.querySelector("#breadcrumb");
    const tablePage = loginPage ? null : prepareTablePage(content, breadcrumb, navigate);
    const databaseActions = !loginPage && (!tablePage || tablePage.kind === "generic") ? prepareDatabasePage(content) : null;
    const databasePage = databaseActions !== null;
    const createActions = databaseActions || (actions.find((action) => action.kind === "create") ? [actions.find((action) => action.kind === "create")] : []);
    let breadcrumbActionsHost = null;
    if (!loginPage && databasePage && breadcrumb && (actions.some((action) => action.kind === "query") || createActions.length > 0)) {
      breadcrumbActionsHost = document.createElement("div");
      breadcrumbActionsHost.className = "at-breadcrumb-actions";
      breadcrumb.appendChild(breadcrumbActionsHost);
    }
    const databaseList = !loginPage && !databasePage && (!tablePage || tablePage.kind === "generic") ? prepareDatabaseListPage(content) : null;
    let databases = databaseList ? databaseList.links : null;
    const databaseCreate = databaseList ? databaseList.databaseCreate : null;
    const databaseListPage = databaseList !== null;
    if (!loginPage && !databases && !tables && dbSelect) {
      const links = [];
      for (const option of Array.from(dbSelect.options)) {
        const value = option.value;
        if (!value) continue;
        const name = (option.textContent || value).trim() || value;
        const url = new URL(location.href);
        url.searchParams.set("db", value);
        url.searchParams.delete("import");
        url.searchParams.delete("sql");
        links.push({ name, href: url.pathname + url.search });
      }
      if (links.length) databases = links;
    }
    if (!databasePage && !databaseListPage && (!tablePage || tablePage.kind === "generic")) {
      prepareCreateTable(content);
      prepareEditFormPage(content);
      prepareImportPage(content);
      prepareSqlPage(content);
      prepareExportPage(content);
      prepareGenericForms(content);
    }
    if (!loginPage) {
      for (const h2 of directChildren(content, "h2")) h2.remove();
    }
    prepareSchemaPage(content);
    for (const table of directChildren(content, "table")) {
      const wrapper = document.createElement("div");
      wrapper.className = "scrollable at-generic-table-wrap";
      table.parentNode?.insertBefore(wrapper, table);
      wrapper.appendChild(table);
    }
    const tableCount = tables ? prepareTableList(tables) : 0;
    const hiddenVersion = foot.querySelector("#version");
    if (hiddenVersion instanceof HTMLElement) {
      hiddenVersion.hidden = true;
      for (const attr of ["href", "target", "rel"]) hiddenVersion.removeAttribute(attr);
      document.body.appendChild(hiddenVersion);
    }
    foot.remove();
    return {
      loginPage,
      username,
      adminerVersion,
      donationHref,
      dbSelect,
      dbForm,
      langSelect: langForm?.querySelector('select[name="lang"]') || null,
      langForm,
      logoutForm,
      tables,
      tableCount,
      databases,
      databaseCreate,
      createActions,
      jumpSearch,
      logins: logins && logins.querySelector("a") ? logins : null,
      actions,
      breadcrumb,
      breadcrumbActionsHost,
      content,
      dataPage: tablePage?.dataPage || null,
      structurePage: tablePage?.structurePage || null
    };
  }
  let disposeRoot = null;
  let mountNode = null;
  let navSeq = 0;
  function unmountShell() {
    if (disposeRoot) {
      disposeRoot();
      disposeRoot = null;
    }
    if (mountNode) {
      mountNode.remove();
      mountNode = null;
    }
  }
  function mountShell() {
    const model = prepareModel(softNavigate);
    if (!model) return;
    mountNode = document.createElement("div");
    mountNode.id = "at-adminer-root";
    document.body.appendChild(mountNode);
    disposeRoot = render(() => createComponent(AdminerApp, {
      model
    }), mountNode);
  }
  function finishNavigation(seq) {
    if (seq === navSeq) document.documentElement.classList.remove("at-navigating");
  }
  function softNavigate(url, opts = {}) {
    const seq = ++navSeq;
    document.documentElement.classList.add("at-navigating");
    announce(t("Loading page…"));
    fetchPage(url).then((page) => {
      if (seq !== navSeq) return;
      if (!page.ok || !page.html) {
        location.href = url;
        return;
      }
      let finalUrl;
      try {
        finalUrl = new URL(page.url);
      } catch {
        location.href = url;
        return;
      }
      if (!isAdminerUrl(finalUrl)) {
        location.href = url;
        return;
      }
      const doc = new DOMParser().parseFromString(page.html, "text/html");
      if (!doc.getElementById("content") || !doc.getElementById("foot")) {
        location.href = finalUrl.href;
        return;
      }
      if (opts.push) {
        let pushed = false;
        try {
          const currentState = Object.assign({}, history.state || {}, {
            atScroll: window.scrollY
          });
          history.replaceState(currentState, "", location.href);
        } catch {
        }
        try {
          history.pushState({
            atScroll: opts.scroll || 0
          }, "", finalUrl.href);
          pushed = location.pathname === finalUrl.pathname && location.search === finalUrl.search;
        } catch {
        }
        if (!pushed) {
          window.location.assign(finalUrl.href);
          return;
        }
      }
      unmountShell();
      replaceBody(doc);
      document.title = doc.title;
      executeBodyScripts();
      mountShell();
      window.scrollTo(0, typeof opts.scroll === "number" ? opts.scroll : 0);
      announce(document.title ? t("Page loaded: {title}", {
        title: document.title
      }) : t("Page loaded"));
    }).catch(() => {
      if (seq === navSeq) {
        announce(t("Navigation failed"));
        location.href = url;
      }
    }).finally(() => finishNavigation(seq));
  }
  function installNavigation() {
    document.addEventListener("click", (event) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }
      const target = event.target instanceof Element ? event.target : null;
      const link = target ? target.closest("a[href]") : null;
      const url = eligibleLink(link);
      if (!url) return;
      if (url.href === location.href) {
        event.preventDefault();
        return;
      }
      event.preventDefault();
      softNavigate(url.href, {
        push: true,
        scroll: 0
      });
    });
    const prefetch = (event) => {
      const target = event.target instanceof Element ? event.target : null;
      const link = target ? target.closest("a[href]") : null;
      const url = eligibleLink(link);
      if (!url) return;
      fetchPage(url.href).catch(() => void 0);
    };
    document.addEventListener("pointerdown", prefetch);
    document.addEventListener("focusin", prefetch);
    window.addEventListener("popstate", (event) => {
      let url;
      try {
        url = new URL(location.href);
      } catch {
        return;
      }
      if (!isAdminerUrl(url)) {
        location.reload();
        return;
      }
      const state = event.state;
      const scroll = state && typeof state.atScroll === "number" ? state.atScroll : 0;
      softNavigate(location.href, {
        push: false,
        scroll
      });
    });
  }
  function installFavicon() {
    const href = brandFavicon();
    const links = Array.from(document.head.querySelectorAll('link[rel~="icon"]'));
    let icon = links.shift();
    if (!icon) {
      icon = document.createElement("link");
      icon.rel = "icon";
      document.head.appendChild(icon);
    }
    for (const extra of links) extra.remove();
    icon.removeAttribute("type");
    icon.removeAttribute("sizes");
    icon.href = href;
  }
  function boot() {
    initI18n();
    installFavicon();
    ensureLiveRegion();
    markBaseGlobalsReady();
    mountShell();
  }
  initThemeConfig();
  capturePageNonce();
  installNavigation();
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, {
      once: true
    });
  } else {
    boot();
  }
})();
