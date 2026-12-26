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
            let i = aStart, sequence = 1, t;
            while (++i < aEnd && i < bEnd) {
              if ((t = map.get(a[i])) == null || t !== index + sequence) break;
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
      const t = document.createElement("template");
      t.innerHTML = html;
      return t.content.firstChild;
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
    const t = typeof value, multi = marker !== void 0;
    parent = multi && current[0] && current[0].parentNode || parent;
    if (t === "string" || t === "number") {
      if (t === "number") {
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
    } else if (value == null || t === "boolean") {
      current = cleanChildren(parent, current, marker);
    } else if (t === "function") {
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
      let item = array[i], prev = current && current[normalized.length], t;
      if (item == null || item === true || item === false) ;
      else if ((t = typeof item) === "object" && item.nodeType) {
        normalized.push(item);
      } else if (Array.isArray(item)) {
        dynamic = normalizeIncomingArray(normalized, item, prev) || dynamic;
      } else if (t === "function") {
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
        const el = current[i];
        if (node !== el) {
          const isParent = el.parentNode === parent;
          if (!inserted && !i) isParent ? parent.replaceChild(node, el) : parent.insertBefore(node, marker);
          else isParent && el.remove();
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
      const el = mount();
      if (el instanceof HTMLHeadElement) {
        const [clean, setClean] = createSignal(false);
        const cleanup = () => setClean(true);
        createRoot((dispose2) => insert(el, () => !clean() ? content() : dispose2(), null));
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
        el.appendChild(container);
        props.ref && props.ref(container);
        onCleanup(() => el.contains(container) && el.removeChild(container));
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
  function readStoredThemeMode() {
    if (typeof window === "undefined") return "system";
    try {
      const value = window.localStorage.getItem(THEME_MODE_KEY);
      if (value === "system" || value === "light" || value === "dark") return value;
    } catch {
    }
    return "system";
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
  function initThemeConfig() {
    currentConfig = typeof window === "undefined" ? {} : window.AdminerThemeConfig || {};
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
  var _tmpl$ = /* @__PURE__ */ template(`<svg viewBox="0 0 16 16"fill=none aria-hidden=true><rect x=2 y=2.5 width=12 height=11 rx=2 stroke=currentColor stroke-width=1.6></rect><path d="M6 2.5v11"stroke=currentColor stroke-width=1.6>`), _tmpl$2 = /* @__PURE__ */ template(`<svg viewBox="0 0 16 16"fill=none aria-hidden=true><path d="m4 6 4 4 4-4"stroke=currentColor stroke-width=1.7 stroke-linecap=round stroke-linejoin=round>`), _tmpl$3 = /* @__PURE__ */ template(`<svg viewBox="0 0 16 16"fill=none aria-hidden=true><circle cx=7 cy=7 r=4.2 stroke=currentColor stroke-width=1.6></circle><path d="m10.2 10.2 3.3 3.3"stroke=currentColor stroke-width=1.6 stroke-linecap=round>`), _tmpl$4 = /* @__PURE__ */ template(`<svg class=at-menu-icon viewBox="0 0 16 16"fill=none aria-hidden=true><rect x=1.8 y=2.5 width=12.4 height=8.8 rx=1.5 stroke=currentColor stroke-width=1.6></rect><path d="M5.5 14h5M8 11.3V14"stroke=currentColor stroke-width=1.6 stroke-linecap=round>`), _tmpl$5 = /* @__PURE__ */ template(`<svg class=at-menu-icon viewBox="0 0 16 16"fill=none aria-hidden=true><circle cx=8 cy=8 r=2.8 stroke=currentColor stroke-width=1.6></circle><path d="M8 1.5v1.4M8 13.1v1.4M1.5 8h1.4M13.1 8h1.4M3.4 3.4l1 1M11.6 11.6l1 1M12.6 3.4l-1 1M4.4 11.6l-1 1"stroke=currentColor stroke-width=1.6 stroke-linecap=round>`), _tmpl$6 = /* @__PURE__ */ template(`<svg class=at-menu-icon viewBox="0 0 16 16"fill=none aria-hidden=true><path d="M13.2 9.9A5.6 5.6 0 0 1 6.1 2.8a5.7 5.7 0 1 0 7.1 7.1z"stroke=currentColor stroke-width=1.6 stroke-linejoin=round>`), _tmpl$7 = /* @__PURE__ */ template(`<svg class=at-menu-icon viewBox="0 0 16 16"fill=none aria-hidden=true><path d="M6 2.5H3.2v11H6M9 5l3 3-3 3M12 8H6"stroke=currentColor stroke-width=1.6 stroke-linecap=round stroke-linejoin=round>`), _tmpl$8 = /* @__PURE__ */ template(`<svg class=at-menu-icon viewBox="0 0 16 16"fill=none aria-hidden=true><circle cx=8 cy=8 r=6 stroke=currentColor stroke-width=1.6></circle><path d="M2 8h12M8 2c2 1.8 3 3.8 3 6s-1 4.2-3 6c-2-1.8-3-3.8-3-6s1-4.2 3-6z"stroke=currentColor stroke-width=1.6>`), _tmpl$9 = /* @__PURE__ */ template(`<div class="header-menu at-dropdown-menu"role=listbox>`), _tmpl$0 = /* @__PURE__ */ template(`<div><button type=button class="input at-dropdown-button"aria-haspopup=listbox><span class=at-dropdown-value></span><span class=at-dropdown-chevron>`), _tmpl$1 = /* @__PURE__ */ template(`<div class="user-menu-role-label at-dropdown-group">`), _tmpl$10 = /* @__PURE__ */ template(`<button type=button role=option>`), _tmpl$11 = /* @__PURE__ */ template(`<span class=user-menu-version>Adminer `), _tmpl$12 = /* @__PURE__ */ template(`<div class=user-menu-divider aria-hidden=true>`), _tmpl$13 = /* @__PURE__ */ template(`<p class=user-menu-note>Adminer is free and developed by <a href=https://www.vrana.cz/ target=_blank rel="noreferrer noopener">Jakub Vrana</a>. A donation helps support its development. <a target=_blank rel="noreferrer noopener">Donate`), _tmpl$14 = /* @__PURE__ */ template(`<button type=button class=user-menu-logout role=menuitem><span>Log out`), _tmpl$15 = /* @__PURE__ */ template(`<div class="header-menu user-menu-panel"role=menu><div class="at-dropdown-row at-theme-row"><span class=user-menu-role-label>Theme</span><div class=at-theme-options role=group aria-label=Theme>`), _tmpl$16 = /* @__PURE__ */ template(`<div class="user-menu at-user-menu"><button type=button class=user-menu-trigger aria-haspopup=menu><span class=user-menu-copy><span class=user-menu-name></span></span><span class=user-menu-chevron>`), _tmpl$17 = /* @__PURE__ */ template(`<div class=at-dropdown-row><span class="user-menu-role-label at-menu-label">Language`), _tmpl$18 = /* @__PURE__ */ template(`<button type=button><span>`), _tmpl$19 = /* @__PURE__ */ template(`<div class="at-new-menu-list at-create-menu-list"role=menu>`), _tmpl$20 = /* @__PURE__ */ template(`<div class="at-new-menu at-breadcrumb-create-menu"><button type=button class="at-breadcrumb-action at-breadcrumb-create-button"aria-haspopup=menu aria-label="New ..."title="New ..."><span class=at-breadcrumb-action-glyph aria-hidden=true>+</span><span class=at-breadcrumb-action-label>New ...`), _tmpl$21 = /* @__PURE__ */ template(`<div class=at-breadcrumb-database-actions>`), _tmpl$22 = /* @__PURE__ */ template(`<a class="at-breadcrumb-action at-breadcrumb-query"title=Query aria-label=Query><span class=at-query-glyph aria-hidden=true>&gt;_`), _tmpl$23 = /* @__PURE__ */ template(`<a class="at-breadcrumb-action at-breadcrumb-create-button"><span class=at-breadcrumb-action-glyph aria-hidden=true>+</span><span class=at-breadcrumb-action-label>New ...`), _tmpl$24 = /* @__PURE__ */ template(`<a>`), _tmpl$25 = /* @__PURE__ */ template(`<span class=at-sidebar-search-icon aria-hidden=true>`), _tmpl$26 = /* @__PURE__ */ template(`<input type=search>`), _tmpl$27 = /* @__PURE__ */ template(`<span class=at-new-ellipsis aria-hidden=true>⋮`), _tmpl$28 = /* @__PURE__ */ template(`<div class=at-new-menu-list role=menu>`), _tmpl$29 = /* @__PURE__ */ template(`<div class=at-new-menu>`), _tmpl$30 = /* @__PURE__ */ template(`<div class=at-sidebar-empty>No matching databases.`), _tmpl$31 = /* @__PURE__ */ template(`<div class="at-sidebar-section at-sidebar-databases"><div class=at-sidebar-section-heading><span>Databases (<!>)</span><div class=at-sidebar-section-actions></div></div><div class=at-sidebar-section-body><ul class="at-sidebar-list at-sidebar-database-list">`), _tmpl$32 = /* @__PURE__ */ template(`<div class=at-sidebar-empty>`), _tmpl$33 = /* @__PURE__ */ template(`<div class=at-sidebar-section><div class=at-sidebar-section-heading><span>Tables (<!>)</span></div><div class=at-sidebar-section-body><div>`), _tmpl$34 = /* @__PURE__ */ template(`<div class="at-sidebar-section at-sidebar-logins"><button type=button class=at-sidebar-section-toggle><span>Logins</span></button><div class=at-sidebar-section-body>`), _tmpl$35 = /* @__PURE__ */ template(`<aside id=at-sidebar class=at-sidebar aria-label="Database navigation"><div class=at-sidebar-tools><div class=at-sidebar-search>`), _tmpl$36 = /* @__PURE__ */ template(`<a class="at-sidebar-section-action at-sidebar-database-add"><span aria-hidden=true>+`), _tmpl$37 = /* @__PURE__ */ template(`<li><a class="at-table-link at-database-link at-database-open">`), _tmpl$38 = /* @__PURE__ */ template(`<span aria-hidden=true>‹`), _tmpl$39 = /* @__PURE__ */ template(`<span aria-hidden=true>›`), _tmpl$40 = /* @__PURE__ */ template(`<div class=at-data-pagination><span class=at-pagination-info></span><div class=at-pagination-controls><label class=at-page-size>Rows per page<select aria-label="Rows per page"><option value=25>25</option><option value=50>50</option><option value=100>100</option></select></label><span class=at-page-nav><span class=at-page-numbers>`), _tmpl$41 = /* @__PURE__ */ template(`<span class=at-page-ellipsis>…`), _tmpl$42 = /* @__PURE__ */ template(`<div class=at-section-tabs-host role=tablist aria-label="Table structure sections">`), _tmpl$43 = /* @__PURE__ */ template(`<div class=at-global-search-host>`), _tmpl$44 = /* @__PURE__ */ template(`<header class=at-adminer-header><div class=at-header-inner><div class=at-header-left><span class="header-brand at-brand"><span class=brand-mark></span></span></div><div class=at-header-right>`), _tmpl$45 = /* @__PURE__ */ template(`<div class=at-db-picker><span class=at-db-label>Database:`), _tmpl$46 = /* @__PURE__ */ template(`<div class="login-screen at-login-shell"><div class=at-login-panel><div class=login-brand aria-label="Adminer theme"><span class="brand-mark login-brand-mark"></span><div><h1></h1><p></p></div></div><div class=at-login-content>`), _tmpl$47 = /* @__PURE__ */ template(`<div class=at-adminer><div class=at-adminer-body><div class=at-sidebar-backdrop></div><main class=at-adminer-main><div class=at-pagebar></div><div class=at-content-slot></div></main></div><div class=at-native-forms hidden>`);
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
  function Dropdown(props) {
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
    const currentLabel = () => {
      const found = props.options.find((option) => option.value === props.value);
      return found ? found.label : props.placeholder || "Select";
    };
    let lastGroup = "";
    return (() => {
      var _el$9 = _tmpl$0(), _el$0 = _el$9.firstChild, _el$1 = _el$0.firstChild, _el$10 = _el$1.nextSibling;
      var _ref$ = wrap;
      typeof _ref$ === "function" ? use(_ref$, _el$9) : wrap = _el$9;
      _el$0.$$click = (event) => {
        event.stopPropagation();
        setOpen(!open());
      };
      insert(_el$1, currentLabel);
      insert(_el$10, createComponent(ChevronIcon, {}));
      insert(_el$9, createComponent(Show, {
        get when() {
          return open();
        },
        get children() {
          var _el$11 = _tmpl$9();
          _el$11.$$click = (event) => event.stopPropagation();
          insert(_el$11, createComponent(For, {
            get each() {
              return props.options;
            },
            children: (option) => {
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
                _el$13.$$click = () => {
                  setOpen(false);
                  if (option.value !== props.value) props.onChange(option.value);
                };
                insert(_el$13, () => option.label);
                createRenderEffect((_p$) => {
                  var _v$4 = `menu-item at-dropdown-option${option.value === props.value ? " selected" : ""}`, _v$5 = option.value === props.value ? "true" : "false";
                  _v$4 !== _p$.e && className(_el$13, _p$.e = _v$4);
                  _v$5 !== _p$.t && setAttribute(_el$13, "aria-selected", _p$.t = _v$5);
                  return _p$;
                }, {
                  e: void 0,
                  t: void 0
                });
                return _el$13;
              })()];
            }
          }));
          return _el$11;
        }
      }), null);
      createRenderEffect((_p$) => {
        var _v$ = `at-dropdown${props.class ? ` ${props.class}` : ""}${open() ? " open" : ""}`, _v$2 = open() ? "true" : "false", _v$3 = props.ariaLabel;
        _v$ !== _p$.e && className(_el$9, _p$.e = _v$);
        _v$2 !== _p$.t && setAttribute(_el$0, "aria-expanded", _p$.t = _v$2);
        _v$3 !== _p$.a && setAttribute(_el$0, "aria-label", _p$.a = _v$3);
        return _p$;
      }, {
        e: void 0,
        t: void 0,
        a: void 0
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
    const username = () => props.model.username || "Account";
    const themeOptions = [{
      value: "system",
      label: "System"
    }, {
      value: "light",
      label: "Light"
    }, {
      value: "dark",
      label: "Dark"
    }];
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
      var _el$14 = _tmpl$16(), _el$15 = _el$14.firstChild, _el$16 = _el$15.firstChild, _el$17 = _el$16.firstChild, _el$20 = _el$16.nextSibling;
      var _ref$2 = wrap;
      typeof _ref$2 === "function" ? use(_ref$2, _el$14) : wrap = _el$14;
      _el$15.$$click = (event) => {
        event.stopPropagation();
        setOpen(!open());
      };
      insert(_el$15, createComponent(Avatar, {
        get name() {
          return username();
        }
      }), _el$16);
      insert(_el$17, username);
      insert(_el$16, createComponent(Show, {
        get when() {
          return props.model.adminerVersion;
        },
        get children() {
          var _el$18 = _tmpl$11();
          _el$18.firstChild;
          insert(_el$18, () => props.model.adminerVersion, null);
          return _el$18;
        }
      }), null);
      insert(_el$20, createComponent(ChevronIcon, {}));
      insert(_el$14, createComponent(Show, {
        get when() {
          return open();
        },
        get children() {
          var _el$21 = _tmpl$15(), _el$22 = _el$21.firstChild, _el$23 = _el$22.firstChild, _el$24 = _el$23.nextSibling;
          _el$21.$$click = (event) => event.stopPropagation();
          insert(_el$21, createComponent(Show, {
            get when() {
              return props.model.langSelect;
            },
            children: (select) => (() => {
              var _el$36 = _tmpl$17(), _el$37 = _el$36.firstChild, _el$38 = _el$37.firstChild;
              insert(_el$37, createComponent(LanguageIcon, {}), _el$38);
              insert(_el$36, createComponent(NativeSelectPicker, {
                get select() {
                  return select();
                },
                label: "Language",
                "class": "at-lang-picker"
              }), null);
              return _el$36;
            })()
          }), _el$22);
          insert(_el$24, createComponent(For, {
            each: themeOptions,
            children: (option) => (() => {
              var _el$39 = _tmpl$18(), _el$40 = _el$39.firstChild;
              _el$39.$$click = (event) => {
                event.stopPropagation();
                setThemeMode(option.value);
              };
              insert(_el$39, (() => {
                var _c$ = memo(() => option.value === "system");
                return () => _c$() ? createComponent(MonitorIcon, {}) : memo(() => option.value === "light")() ? createComponent(SunIcon, {}) : createComponent(MoonIcon, {});
              })(), _el$40);
              insert(_el$40, () => option.label);
              createRenderEffect((_p$) => {
                var _v$6 = `at-theme-option${themeMode() === option.value ? " active" : ""}`, _v$7 = themeMode() === option.value ? "true" : "false";
                _v$6 !== _p$.e && className(_el$39, _p$.e = _v$6);
                _v$7 !== _p$.t && setAttribute(_el$39, "aria-pressed", _p$.t = _v$7);
                return _p$;
              }, {
                e: void 0,
                t: void 0
              });
              return _el$39;
            })()
          }));
          insert(_el$21, createComponent(Show, {
            get when() {
              return memo(() => !!props.model.donationHref)() && showDonationNote();
            },
            get children() {
              return [_tmpl$12(), (() => {
                var _el$26 = _tmpl$13(), _el$27 = _el$26.firstChild, _el$29 = _el$27.nextSibling, _el$30 = _el$29.nextSibling, _el$32 = _el$30.nextSibling;
                createRenderEffect(() => setAttribute(_el$32, "href", props.model.donationHref));
                return _el$26;
              })()];
            }
          }), null);
          insert(_el$21, createComponent(Show, {
            get when() {
              return memo(() => !!props.model.logoutForm)() && showLogout();
            },
            get children() {
              return [_tmpl$12(), (() => {
                var _el$34 = _tmpl$14(), _el$35 = _el$34.firstChild;
                _el$34.$$click = logout;
                insert(_el$34, createComponent(LogoutIcon, {}), _el$35);
                return _el$34;
              })()];
            }
          }), null);
          return _el$21;
        }
      }), null);
      createRenderEffect(() => setAttribute(_el$15, "aria-expanded", open() ? "true" : "false"));
      return _el$14;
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
      var _el$41 = _tmpl$21();
      insert(_el$41, createComponent(Show, {
        get when() {
          return queryAction();
        },
        children: (action) => (() => {
          var _el$45 = _tmpl$22();
          createRenderEffect(() => setAttribute(_el$45, "href", action().href));
          return _el$45;
        })()
      }), null);
      insert(_el$41, createComponent(Show, {
        get when() {
          return singleCreateAction();
        },
        children: (action) => (() => {
          var _el$46 = _tmpl$23();
          createRenderEffect((_p$) => {
            var _v$8 = action().href, _v$9 = action().label || "New ...", _v$0 = action().label || "New ...";
            _v$8 !== _p$.e && setAttribute(_el$46, "href", _p$.e = _v$8);
            _v$9 !== _p$.t && setAttribute(_el$46, "title", _p$.t = _v$9);
            _v$0 !== _p$.a && setAttribute(_el$46, "aria-label", _p$.a = _v$0);
            return _p$;
          }, {
            e: void 0,
            t: void 0,
            a: void 0
          });
          return _el$46;
        })()
      }), null);
      insert(_el$41, createComponent(Show, {
        get when() {
          return createActions().length > 1;
        },
        get children() {
          var _el$42 = _tmpl$20(), _el$43 = _el$42.firstChild;
          var _ref$3 = createWrap;
          typeof _ref$3 === "function" ? use(_ref$3, _el$42) : createWrap = _el$42;
          _el$43.$$click = (event) => {
            event.preventDefault();
            event.stopPropagation();
            setCreateOpen(!createOpen());
          };
          insert(_el$42, createComponent(Show, {
            get when() {
              return createOpen();
            },
            get children() {
              var _el$44 = _tmpl$19();
              insert(_el$44, createComponent(For, {
                get each() {
                  return createActions();
                },
                children: (action) => (() => {
                  var _el$47 = _tmpl$24();
                  _el$47.$$click = () => setCreateOpen(false);
                  insert(_el$47, () => action.label);
                  createRenderEffect((_p$) => {
                    var _v$1 = `at-action-link at-action-${action.kind}`, _v$10 = action.href;
                    _v$1 !== _p$.e && className(_el$47, _p$.e = _v$1);
                    _v$10 !== _p$.t && setAttribute(_el$47, "href", _p$.t = _v$10);
                    return _p$;
                  }, {
                    e: void 0,
                    t: void 0
                  });
                  return _el$47;
                })()
              }));
              return _el$44;
            }
          }), null);
          createRenderEffect(() => setAttribute(_el$43, "aria-expanded", createOpen() ? "true" : "false"));
          return _el$42;
        }
      }), null);
      return _el$41;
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
    };
    const emptyText = () => {
      if (props.model.tableCount === 0) return "No tables in this database.";
      if (shown() === 0) return "No matching tables.";
      return "";
    };
    const visibleDatabases = () => {
      const list = props.model.databases || [];
      const needle = query().trim().toLowerCase();
      if (!needle) return list;
      return list.filter((db) => db.name.toLowerCase().includes(needle));
    };
    const searchLabel = () => props.model.databases ? "Search databases" : "Search tables";
    const renderAction = (action) => (() => {
      var _el$48 = _tmpl$24();
      _el$48.$$click = () => {
        setActionsOpen(false);
      };
      insert(_el$48, () => action.label);
      createRenderEffect((_p$) => {
        var _v$11 = `at-action-link at-action-${action.kind}`, _v$12 = action.href;
        _v$11 !== _p$.e && className(_el$48, _p$.e = _v$11);
        _v$12 !== _p$.t && setAttribute(_el$48, "href", _p$.t = _v$12);
        return _p$;
      }, {
        e: void 0,
        t: void 0
      });
      return _el$48;
    })();
    return (() => {
      var _el$49 = _tmpl$35(), _el$50 = _el$49.firstChild, _el$51 = _el$50.firstChild;
      insert(_el$51, createComponent(Show, {
        get when() {
          return hasSearchableNav();
        },
        get children() {
          return [(() => {
            var _el$52 = _tmpl$25();
            insert(_el$52, createComponent(SearchIcon, {}));
            return _el$52;
          })(), (() => {
            var _el$53 = _tmpl$26();
            _el$53.$$input = (event) => filterTables(event.currentTarget.value);
            createRenderEffect((_p$) => {
              var _v$13 = searchLabel(), _v$14 = searchLabel();
              _v$13 !== _p$.e && setAttribute(_el$53, "placeholder", _p$.e = _v$13);
              _v$14 !== _p$.t && setAttribute(_el$53, "aria-label", _p$.t = _v$14);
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
          var _el$54 = _tmpl$29();
          var _ref$4 = actionsWrap;
          typeof _ref$4 === "function" ? use(_ref$4, _el$54) : actionsWrap = _el$54;
          insert(_el$54, createComponent(Button, {
            type: "button",
            variant: "ghost",
            size: "sm",
            "class": "at-new-button",
            "aria-haspopup": "menu",
            get ["aria-expanded"]() {
              return actionsOpen() ? "true" : "false";
            },
            "aria-label": "More actions",
            title: "Actions",
            onClick: (event) => {
              event.stopPropagation();
              setActionsOpen(!actionsOpen());
            },
            get children() {
              return _tmpl$27();
            }
          }), null);
          insert(_el$54, createComponent(Show, {
            get when() {
              return actionsOpen();
            },
            get children() {
              var _el$56 = _tmpl$28();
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
          var _el$57 = _tmpl$31(), _el$58 = _el$57.firstChild, _el$59 = _el$58.firstChild, _el$60 = _el$59.firstChild, _el$62 = _el$60.nextSibling;
          _el$62.nextSibling;
          var _el$63 = _el$59.nextSibling, _el$64 = _el$58.nextSibling, _el$65 = _el$64.firstChild;
          insert(_el$59, () => props.model.databases.length, _el$62);
          insert(_el$63, createComponent(Show, {
            get when() {
              return createDatabaseAction();
            },
            children: (action) => (() => {
              var _el$79 = _tmpl$36();
              createRenderEffect((_p$) => {
                var _v$17 = action().href, _v$18 = action().label || "Create database", _v$19 = action().label || "Create database";
                _v$17 !== _p$.e && setAttribute(_el$79, "href", _p$.e = _v$17);
                _v$18 !== _p$.t && setAttribute(_el$79, "title", _p$.t = _v$18);
                _v$19 !== _p$.a && setAttribute(_el$79, "aria-label", _p$.a = _v$19);
                return _p$;
              }, {
                e: void 0,
                t: void 0,
                a: void 0
              });
              return _el$79;
            })()
          }));
          insert(_el$65, createComponent(For, {
            get each() {
              return visibleDatabases();
            },
            children: (db) => (() => {
              var _el$80 = _tmpl$37(), _el$81 = _el$80.firstChild;
              insert(_el$81, () => db.name);
              createRenderEffect((_p$) => {
                var _v$20 = db.href, _v$21 = `Open database ${db.name}`, _v$22 = `Open database ${db.name}`;
                _v$20 !== _p$.e && setAttribute(_el$81, "href", _p$.e = _v$20);
                _v$21 !== _p$.t && setAttribute(_el$81, "title", _p$.t = _v$21);
                _v$22 !== _p$.a && setAttribute(_el$81, "aria-label", _p$.a = _v$22);
                return _p$;
              }, {
                e: void 0,
                t: void 0,
                a: void 0
              });
              return _el$80;
            })()
          }));
          insert(_el$64, createComponent(Show, {
            get when() {
              return visibleDatabases().length === 0;
            },
            get children() {
              return _tmpl$30();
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
          var _el$67 = _tmpl$33(), _el$68 = _el$67.firstChild, _el$69 = _el$68.firstChild, _el$70 = _el$69.firstChild, _el$72 = _el$70.nextSibling;
          _el$72.nextSibling;
          var _el$73 = _el$68.nextSibling, _el$74 = _el$73.firstChild;
          insert(_el$69, () => props.model.tableCount, _el$72);
          var _ref$5 = tablesHost;
          typeof _ref$5 === "function" ? use(_ref$5, _el$74) : tablesHost = _el$74;
          insert(_el$73, createComponent(Show, {
            get when() {
              return emptyText();
            },
            get children() {
              var _el$75 = _tmpl$32();
              insert(_el$75, emptyText);
              return _el$75;
            }
          }), null);
          return _el$67;
        }
      }), null);
      insert(_el$49, createComponent(Show, {
        get when() {
          return props.model.logins;
        },
        get children() {
          var _el$76 = _tmpl$34(), _el$77 = _el$76.firstChild, _el$78 = _el$77.nextSibling;
          _el$77.$$click = () => setLoginsCollapsed(!loginsCollapsed());
          var _ref$6 = loginsHost;
          typeof _ref$6 === "function" ? use(_ref$6, _el$78) : loginsHost = _el$78;
          createRenderEffect((_p$) => {
            var _v$15 = loginsCollapsed() ? "false" : "true", _v$16 = loginsCollapsed();
            _v$15 !== _p$.e && setAttribute(_el$77, "aria-expanded", _p$.e = _v$15);
            _v$16 !== _p$.t && (_el$78.hidden = _p$.t = _v$16);
            return _p$;
          }, {
            e: void 0,
            t: void 0
          });
          return _el$76;
        }
      }), null);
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
      if (loading()) return "Loading rows…";
      if (total() === 0) return "No rows";
      return `Showing ${rangeStart() + 1}–${rangeEnd()} of ${total()} rows`;
    };
    return (() => {
      var _el$82 = _tmpl$40(), _el$83 = _el$82.firstChild, _el$84 = _el$83.nextSibling, _el$85 = _el$84.firstChild, _el$86 = _el$85.firstChild, _el$87 = _el$86.nextSibling, _el$88 = _el$85.nextSibling, _el$90 = _el$88.firstChild;
      insert(_el$83, info);
      _el$87.addEventListener("change", (event) => {
        setPageSize(Number(event.currentTarget.value) || 25);
        setPage(0);
      });
      insert(_el$88, createComponent(Button, {
        type: "button",
        variant: "secondary",
        size: "sm",
        "class": "at-page-button at-page-prev",
        title: "Previous page",
        "aria-label": "Previous page",
        get disabled() {
          return loading() || safePage() === 0;
        },
        onClick: () => setPage(Math.max(0, safePage() - 1)),
        get children() {
          return _tmpl$38();
        }
      }), _el$90);
      insert(_el$90, createComponent(For, {
        get each() {
          return items();
        },
        children: (item) => item === "ellipsis" ? _tmpl$41() : createComponent(Button, {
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
      insert(_el$88, createComponent(Button, {
        type: "button",
        variant: "secondary",
        size: "sm",
        "class": "at-page-button at-page-next",
        title: "Next page",
        "aria-label": "Next page",
        get disabled() {
          return loading() || safePage() >= pages() - 1;
        },
        onClick: () => setPage(Math.min(pages() - 1, safePage() + 1)),
        get children() {
          return _tmpl$39();
        }
      }), null);
      createRenderEffect((_p$) => {
        var _v$23 = pages() <= 1, _v$24 = loading() ? "true" : "false", _v$25 = loading();
        _v$23 !== _p$.e && (_el$82.hidden = _p$.e = _v$23);
        _v$24 !== _p$.t && setAttribute(_el$82, "aria-busy", _p$.t = _v$24);
        _v$25 !== _p$.a && (_el$87.disabled = _p$.a = _v$25);
        return _p$;
      }, {
        e: void 0,
        t: void 0,
        a: void 0
      });
      createRenderEffect(() => _el$87.value = String(pageSize()));
      return _el$82;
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
      var _el$93 = _tmpl$42();
      insert(_el$93, createComponent(TabBar, {
        get tabs() {
          return tabs();
        },
        get active() {
          return active();
        },
        onSelect: (id) => setActive(id)
      }));
      return _el$93;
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
          kind: "Table"
        });
      }
      for (const action of props.actions) {
        if (action.label && action.href) entries.push({
          name: action.label,
          href: action.href,
          kind: "Action"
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
            kind: "Database"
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
          input.placeholder = "Search actions and tables…";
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
      var _el$94 = _tmpl$43();
      var _ref$7 = host;
      typeof _ref$7 === "function" ? use(_ref$7, _el$94) : host = _el$94;
      return _el$94;
    })();
  }
  function Header(props) {
    return (() => {
      var _el$95 = _tmpl$44(), _el$96 = _el$95.firstChild, _el$97 = _el$96.firstChild, _el$98 = _el$97.firstChild, _el$99 = _el$98.firstChild, _el$100 = _el$97.nextSibling;
      insert(_el$99, createComponent(BrandMark, {}));
      insert(_el$97, createComponent(Show, {
        get when() {
          return props.model.dbSelect;
        },
        children: (select) => (() => {
          var _el$101 = _tmpl$45();
          _el$101.firstChild;
          insert(_el$101, createComponent(NativeSelectPicker, {
            get select() {
              return select();
            },
            label: "Database",
            placeholder: "Select database",
            skipEmpty: true,
            "class": "at-db-picker-select"
          }), null);
          return _el$101;
        })()
      }), null);
      insert(_el$100, createComponent(GlobalSearch, {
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
      insert(_el$100, createComponent(Show, {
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
              label: "Language",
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
      createRenderEffect(() => setAttribute(_el$98, "aria-label", themeBrand().title));
      return _el$95;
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
      setSidebarCollapsed(localStorage.getItem("adminerThemeSidebarCollapsed") === "1");
    } catch {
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
        var _el$103 = _tmpl$46(), _el$104 = _el$103.firstChild, _el$105 = _el$104.firstChild, _el$106 = _el$105.firstChild, _el$107 = _el$106.nextSibling, _el$108 = _el$107.firstChild, _el$109 = _el$108.nextSibling, _el$110 = _el$105.nextSibling;
        insert(_el$106, createComponent(BrandMark, {
          "class": "login-logo"
        }));
        insert(_el$108, () => themeBrand().title);
        insert(_el$109, () => themeBrand().subtitle);
        var _ref$8 = contentHost;
        typeof _ref$8 === "function" ? use(_ref$8, _el$110) : contentHost = _el$110;
        return _el$103;
      })();
    }
    return (() => {
      var _el$111 = _tmpl$47(), _el$112 = _el$111.firstChild, _el$113 = _el$112.firstChild, _el$114 = _el$113.nextSibling, _el$115 = _el$114.firstChild, _el$116 = _el$115.nextSibling, _el$117 = _el$112.nextSibling;
      insert(_el$111, createComponent(Header, {
        model
      }), _el$112);
      insert(_el$111, createComponent(Show, {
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
              title: "Toggle sidebar",
              "aria-label": "Toggle sidebar",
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
      }), _el$112);
      insert(_el$112, createComponent(Sidebar, {
        model
      }), _el$113);
      _el$113.$$click = () => setSidebarOpen(false);
      var _ref$9 = breadcrumbHost;
      typeof _ref$9 === "function" ? use(_ref$9, _el$115) : breadcrumbHost = _el$115;
      var _ref$0 = contentHost;
      typeof _ref$0 === "function" ? use(_ref$0, _el$116) : contentHost = _el$116;
      var _ref$1 = hiddenFormsHost;
      typeof _ref$1 === "function" ? use(_ref$1, _el$117) : hiddenFormsHost = _el$117;
      insert(_el$111, createComponent(Show, {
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
      insert(_el$111, createComponent(Show, {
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
      insert(_el$111, createComponent(Show, {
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
      return _el$111;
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
        select.title = `Browse ${name}`;
        select.className = `at-table-link${active ? " active" : ""}`;
        select.setAttribute("aria-label", `Browse table ${name}`);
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
        structure.title = `Edit table ${name}`;
        structure.setAttribute("aria-label", `Edit table ${name}`);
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
        label = "New table";
      } else if (href.includes("sql=")) {
        kind = "query";
        label = "New query";
      } else if (href.includes("import=")) {
        kind = "import";
        label = "Import";
      } else if (href.includes("dump=") || href.includes("export=")) {
        kind = "export";
        label = "Export";
      }
      return { href, label, kind };
    });
  }
  function createActionRowButton(href) {
    const button = document.createElement("a");
    button.className = "btn btn-primary btn-sm at-add-row-button at-breadcrumb-add-row";
    button.href = href;
    button.textContent = "New Row";
    button.title = "Insert a new row";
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
      indexes: "Indexes",
      foreign: "Foreign keys",
      checks: "Checks",
      triggers: "Triggers"
    };
    const empties = {
      indexes: "No secondary indexes defined.",
      foreign: "No foreign keys defined.",
      checks: "No checks defined.",
      triggers: "No triggers defined."
    };
    const sectionLabels = {
      indexes: "Manage indexes",
      foreign: "Add foreign key",
      checks: "Add check",
      triggers: "Add trigger"
    };
    const sections = [
      { key: "columns", label: "Columns", count: columnCount, panel: columnsPanel }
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
        empty.textContent = empties[item.key] || "No entries.";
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
    const text = String(value).trim().replace(/^~\s*/, "");
    if (!text) return "";
    if (/\brows?\b/i.test(text)) return text;
    return `${text} ${text === "1" ? "row" : "rows"}`;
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
          target.rowsEl.title = "Row count";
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
            target.tablesEl.textContent = `${count} ${count === 1 ? "table" : "tables"}`;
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
    prev.title = "Previous page";
    prev.setAttribute("aria-label", "Previous page");
    const prevGlyph = document.createElement("span");
    prevGlyph.setAttribute("aria-hidden", "true");
    prevGlyph.textContent = "‹";
    prev.appendChild(prevGlyph);
    const numbers = document.createElement("span");
    numbers.className = "at-page-numbers";
    const next = document.createElement("button");
    next.type = "button";
    next.className = "at-page-button at-page-next";
    next.title = "Next page";
    next.setAttribute("aria-label", "Next page");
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
        info.textContent = `Showing ${start + 1}–${end} of ${total} ${options.unit}`;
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
          button.setAttribute("aria-label", `Page ${entry + 1}`);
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
        searchOp.setAttribute("aria-label", "Search operator");
        searchOp.title = "Search operator";
        stripAdminerEvents(searchOp);
        searchForm.appendChild(searchOp);
      }
      searchQuery.classList.add("at-search-input");
      searchQuery.placeholder = "Search across table data…";
      searchQuery.setAttribute("aria-label", "Search table data");
      stripAdminerEvents(searchQuery);
      searchForm.appendChild(searchQuery);
      if (searchSubmit) {
        searchSubmit.classList.add("at-search-submit");
        searchSubmit.value = "Search";
        searchSubmit.setAttribute("aria-label", "Search table data");
        stripAdminerEvents(searchSubmit);
        searchForm.appendChild(searchSubmit);
      } else {
        const fallback = document.createElement("input");
        fallback.type = "submit";
        fallback.className = "at-search-submit";
        fallback.value = "Search";
        fallback.setAttribute("aria-label", "Search table data");
        searchForm.appendChild(fallback);
      }
      const trail = document.createElement("span");
      trail.className = "at-breadcrumb-trail";
      while (breadcrumb.firstChild) trail.appendChild(breadcrumb.firstChild);
      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = "at-table-search-toggle at-database-search-toggle";
      toggle.title = "Search table data";
      toggle.setAttribute("aria-label", "Search table data");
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
      selectWrap.title = `Select ${entry.name}`;
      entry.checkbox.classList.add("at-database-select");
      entry.checkbox.checked = false;
      entry.checkbox.setAttribute("aria-label", `Select ${entry.name}`);
      selectWrap.appendChild(entry.checkbox);
      item.appendChild(selectWrap);
      const dataLink = document.createElement("a");
      dataLink.className = "at-table-link at-database-link";
      dataLink.href = entry.dataHref;
      dataLink.textContent = entry.name;
      const meta = [entry.engine, entry.collation].filter(Boolean).join(" · ");
      dataLink.title = meta ? `Browse ${entry.name} (${meta})` : `Browse ${entry.name}`;
      dataLink.setAttribute("aria-label", `Browse ${entry.name}`);
      if (entry.isView) {
        const kind = document.createElement("span");
        kind.className = "at-database-kind";
        kind.textContent = "View";
        dataLink.appendChild(kind);
      }
      item.appendChild(dataLink);
      const count = document.createElement("span");
      count.className = "at-database-meta at-database-rows";
      count.setAttribute("aria-label", `${entry.name} row count`);
      count.textContent = entry.initialRows;
      count.title = "Row count";
      item.appendChild(count);
      rowTargets.push({ name: entry.name, rowsEl: count });
      const editLink = document.createElement("a");
      editLink.className = "at-table-structure at-table-edit at-database-edit";
      editLink.href = entry.editHref;
      editLink.title = `Edit table ${entry.name}`;
      editLink.setAttribute("aria-label", `Edit table ${entry.name}`);
      item.appendChild(editLink);
      list.appendChild(item);
    }
    if (!entries.length) {
      const empty = document.createElement("p");
      empty.className = "at-data-empty";
      empty.textContent = "No tables or views in this database.";
      list.appendChild(empty);
    }
    const toolbar = document.createElement("div");
    toolbar.className = "at-database-list-toolbar at-database-list-header";
    const selectAllLabel = document.createElement("label");
    selectAllLabel.className = "at-database-select-all";
    selectAllLabel.title = "Select all tables";
    const selectAll = document.createElement("input");
    selectAll.type = "checkbox";
    selectAll.setAttribute("aria-label", "Select all tables");
    selectAllLabel.appendChild(selectAll);
    const headerCell = (className2, label) => {
      const span = document.createElement("span");
      span.className = `at-database-col ${className2}`;
      span.textContent = label;
      return span;
    };
    toolbar.append(
      selectAllLabel,
      headerCell("at-database-col-name", "Table name"),
      headerCell("at-database-col-rows", "Row count"),
      headerCell("at-database-col-actions", "Actions")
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
      { unit: "tables", unitLabel: "Tables per page", insertBefore: bulk }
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
      ["New table", "create"],
      ["New view", "view"],
      ["New procedure", "procedure"],
      ["New function", "function"],
      ["New event", "event"]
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
          label: (link.textContent || "").trim() || "Create database",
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
      ["at-database-col-name", "Database"],
      ["at-database-col-rows", "Tables"],
      ["at-database-col-actions", "Actions"]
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
      link.title = `Open ${entry.name}`;
      link.setAttribute("aria-label", `Open database ${entry.name}`);
      item.appendChild(link);
      const tables = document.createElement("span");
      tables.className = "at-database-meta at-database-tables";
      tables.setAttribute("aria-label", `${entry.name} table count`);
      item.appendChild(tables);
      const schemaLink = document.createElement("a");
      schemaLink.className = "at-database-schema-link";
      const schemaUrl = new URL(entry.href, location.href);
      for (const key of actionParams) schemaUrl.searchParams.delete(key);
      schemaUrl.searchParams.set("schema", "");
      schemaLink.href = schemaUrl.pathname + schemaUrl.search;
      schemaLink.textContent = "Schema";
      schemaLink.title = `Database schema for ${entry.name}`;
      schemaLink.setAttribute("aria-label", `Open database schema for ${entry.name}`);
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
        { unit: "databases", unitLabel: "Databases per page" }
      );
      loadDatabaseListStats(listTargets);
    } else {
      const empty = document.createElement("p");
      empty.className = "at-data-empty";
      empty.textContent = "No databases available.";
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
      save.dataset.actionLabel = "Save";
      save.setAttribute("aria-label", "Save changes");
      const cancel = document.createElement("button");
      cancel.type = "button";
      cancel.className = "at-inline-cancel";
      cancel.textContent = "✕";
      cancel.dataset.actionLabel = "Cancel";
      cancel.setAttribute("aria-label", "Cancel editing this cell");
      actions.append(save, cancel);
      cell.appendChild(actions);
      const cancelCell = () => {
        const markup = originalCellMarkup.get(cell);
        if (markup === void 0) return;
        originalCellMarkup.delete(cell);
        cell.classList.remove("at-inline-editing");
        cell.innerHTML = markup;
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
    table.addEventListener("click", (event) => {
      const target = event.target instanceof Element ? event.target : null;
      const cell = target?.closest("td.at-data-cell");
      if (!cell || !target || !cell.hasAttribute("data-at-edit-href")) return;
      if (target.closest("a, button, input, select, textarea, label")) return;
      if (window.getSelection && String(window.getSelection()).length) return;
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
  function stripAdminerEvents(el) {
    for (const attr of Array.from(el.attributes)) {
      if (attr.name.startsWith("data-on")) el.removeAttribute(attr.name);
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
        plainLegend(fieldset, "Columns");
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
        plainLegend(fieldset, "Sort");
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
      valueInput.placeholder = "Search…";
      valueInput.setAttribute("aria-label", "Search table");
    }
    if (submitInput) {
      stripAdminerEvents(submitInput);
      submitInput.classList.add("at-search-submit");
      submitInput.value = "Search";
      submitInput.setAttribute("aria-label", "Search table");
    }
    if (columnSelect) {
      stripAdminerEvents(columnSelect);
      const emptyColumn = columnSelect.querySelector('option[value=""]');
      if (emptyColumn) emptyColumn.textContent = "All columns";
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
      if (columnSelect) addField("Column", columnSelect);
      if (operatorSelect) addField("Operator", operatorSelect);
      morePanel.appendChild(pair);
    }
    for (const fieldset of advancedFields) morePanel.appendChild(fieldset);
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "at-filter-more-toggle";
    toggle.textContent = "Advanced";
    toggle.setAttribute("aria-expanded", "false");
    toggle.setAttribute("aria-label", "Advanced table filters");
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
      fallback.value = "Search";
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
      toggle.title = "Search table";
      toggle.setAttribute("aria-label", "Search table");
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
          title.textContent = "Export";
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
            input.title = "Export selected rows";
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
            action.title = `${name.charAt(0).toUpperCase()}${name.slice(1)} selected rows`;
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
          saveInput.value = "Save changes";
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
          message.textContent = "No rows in this table.";
        }
      }
      return null;
    }
    table.classList.add("at-data-grid");
    const hasRowSelection = Boolean(resultForm.querySelector('input[name="check[]"]'));
    if (!hasRowSelection) table.classList.add("at-no-check");
    const wrap = table.closest(".scrollable");
    wrap?.classList.add("at-data-grid-wrap");
    const rows = Array.from(table.querySelectorAll("tbody tr"));
    const decorateDataRow = (row, rowIndex) => {
      if (!hasRowSelection) {
        for (const input of Array.from(
          row.querySelectorAll('input[name="check[]"], input#all-page')
        )) {
          input.remove();
        }
      }
      const checkboxCell = row.querySelector("td:first-child");
      if (checkboxCell) checkboxCell.classList.add("at-check-cell");
      const numberCell = document.createElement("td");
      numberCell.className = "at-row-number";
      numberCell.textContent = String(rowIndex + 1);
      row.insertBefore(
        numberCell,
        checkboxCell ? checkboxCell.nextSibling : row.firstChild
      );
      const edit = row.querySelector("a.edit");
      const href = edit?.getAttribute("href") || "";
      for (const cell of Array.from(row.children)) {
        if (!(cell instanceof HTMLTableCellElement)) continue;
        if (!cell.id.startsWith("val[")) continue;
        cell.classList.add("at-data-cell");
        if (href) {
          cell.title = "Click to edit value (Shift+click opens full edit form)";
          cell.setAttribute("data-at-edit-href", href);
          cell.tabIndex = 0;
        } else {
          cell.removeAttribute("title");
          cell.removeAttribute("data-at-edit-href");
          cell.removeAttribute("tabindex");
        }
      }
    };
    const headerRow = table.querySelector("thead tr");
    if (headerRow) {
      const rowNumberHeader = document.createElement("th");
      rowNumberHeader.className = "at-row-number";
      rowNumberHeader.scope = "col";
      rowNumberHeader.textContent = "#";
      const checkboxHeader = headerRow.firstElementChild;
      headerRow.insertBefore(
        rowNumberHeader,
        checkboxHeader ? checkboxHeader.nextSibling : headerRow.firstChild
      );
    }
    rows.forEach((row, rowIndex) => decorateDataRow(row, rowIndex));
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
    }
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
            decorateDataRow(row, rows.length);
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
          option.textContent = "Value";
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
        innodb.textContent = "InnoDB (MySQL default)";
      }
      const selected = Array.from(engine.options).some((option) => option.value === engine.value);
      if (innodb && (!engine.value || !selected)) engine.value = "InnoDB";
    }
    if (!isNewTable) return;
    const hint = document.createElement("p");
    hint.className = "at-create-hint";
    hint.textContent = "InnoDB is selected by default (MySQL-compatible storage engine). A_I selects the auto-increment column. Add at least one column before saving.";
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
          error.textContent = "Add at least one column name before saving the table.";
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
      toggle.textContent = "Expand full query";
      toggle.setAttribute("aria-expanded", "false");
      toggle.addEventListener("click", () => {
        const expanded = wrapper.classList.toggle("expanded");
        toggle.setAttribute("aria-expanded", expanded ? "true" : "false");
        toggle.textContent = expanded ? "Collapse query" : "Expand full query";
      });
      toolbar.appendChild(toggle);
      wrapper.appendChild(toolbar);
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
        fieldset.remove();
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
      queryInput.placeholder = "Enter SQL command…";
      queryInput.setAttribute("aria-label", "SQL command");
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
    }).catch(() => {
      if (seq === navSeq) location.href = url;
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
    installFavicon();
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
