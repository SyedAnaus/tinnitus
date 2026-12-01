// Loads the models and results exported by the analysis scripts (once per page load).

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

// response: the treatment-response model and study results (analysis/treatment_response.py)
// thi: the questionnaire model (analysis/thi_items.py)
// interview: the interview's test on 123 real patients (analysis/simulate_interview.mjs)
export async function allModels() {
  const [response, thi, interview] = await Promise.all([load("models/response.json"), load("models/thi.json"), load("models/interview.json")]);
  return { response, thi, interview };
}
