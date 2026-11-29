// Loads the models exported by the analysis scripts (once per page load).

const cache = new Map();

function load(path) {
  if (!cache.has(path)) {
    cache.set(path, fetch(path).then((r) => {
      if (!r.ok) throw new Error(`Could not load ${path} (${r.status})`);
      return r.json();
    }));
  }
  return cache.get(path);
}

export const triageModel = () => load("models/triage.json");
export const typesModel = () => load("models/types.json");
export const replayCases = () => load("models/replay_cases.json");
export const audiogramPrior = () => load("models/audiogram_prior.json");
export const allModels = async () => {
  const [types, triage] = await Promise.all([typesModel(), triageModel()]);
  return { types, triage };
};
