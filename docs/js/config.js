// Names and addresses shared by the page, the engine worker and the service worker.
//
// This is a plain script, not a module, because the service worker loads it with importScripts().
// It puts one object on "self" (the global object in all three places), so everyone reads the same values.
//
// All my web apps share one address (johnbui765.github.io), and with it one Cache Storage and one
// localStorage. That is why every name below starts with this app's own prefix.
self.ZH = {
  PREFIX: 'zh-transcribe-',                    // every cache of this app starts with this
  MODEL_CACHE: 'zh-transcribe-model-v1',       // change it only when the model files themselves change
  STORAGE_PREFIX: 'zh-transcribe:',            // every localStorage key of this app starts with this

  MODEL_DIR: 'model/',                         // both paths are relative to index.html
  ENGINE_DIR: 'vendor/onnxruntime-web/',

  SAMPLE_RATE: 16000,                          // the speech model only understands 16,000 samples a second
};
