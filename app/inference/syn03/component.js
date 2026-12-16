"use strict";

(function (root) {
    const modes = ["mlp", "sage", "sage_no_edges", "sage_shuffled"];
    const seeds = [31, 47, 59];
    const classes = ["beam", "column", "slab", "wall"];
    const fixtureIds = ["validation-000", "validation-002", "validation-005"];
    const inputs = ["span_m", "depth_m", "design_indicator"];
    const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);
    const finite = value => typeof value === "number" && Number.isFinite(value);
    const vector = (row, size) => Array.isArray(row) && row.length === size && row.every(finite);
    const plain = value => value !== null && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype;
    const fields = (value, required, optional = []) => plain(value) && required.every(key => Object.hasOwn(value, key)) &&
        Object.keys(value).every(key => required.includes(key) || optional.includes(key));

    function check(condition, message) {
        if (!condition) throw Error(message);
    }

    function graphDegrees(edges) {
        check(Array.isArray(edges) && edges.length === 112, "Expected 112 undirected edges");
        const degrees = Array(64).fill(0);
        const seen = new Set();
        for (const edge of edges) {
            check(Array.isArray(edge) && edge.length === 2, "Invalid edge shape");
            const [u, v] = edge;
            check(Number.isInteger(u) && Number.isInteger(v) && 0 <= u && u < v && v < 64, "Invalid edge indices");
            const key = u * 64 + v;
            check(!seen.has(key), "Duplicate edge");
            seen.add(key);
            degrees[u]++;
            degrees[v]++;
        }
        return degrees;
    }

    function checkInputs(fixtures, fitted) {
        check(same(fitted.features, [...inputs, ...classes]) && same(fitted.classes, classes), "Invalid feature order");
        check(vector(fitted.minimum, 3) && vector(fitted.maximum, 3) &&
            fitted.minimum.every((low, index) => low < fitted.maximum[index]), "Invalid numeric marginals");
        check(same(Object.keys(fitted.models), modes), "Invalid model variants");
        for (const mode of modes) {
            const modelSeeds = fitted.models[mode];
            check(same(modelSeeds.map(model => model.seed), seeds), "Invalid seed identities");
            const shapes = mode === "mlp" ? [[32, 7], [16, 32], [1, 16]] : [[32, 14], [32, 64], [1, 32]];
            for (const model of modelSeeds) {
                check(model.mode === mode && vector(model.mean, 7) && vector(model.scale, 7) &&
                    model.scale.every(scale => scale > 0) && finite(model.target_mean) &&
                    finite(model.target_scale) && model.target_scale > 0, "Invalid model preprocessing");
                check(model.layers.length === shapes.length && model.layers.every(({ weight, bias }, index) => {
                    const [output, input] = shapes[index];
                    return vector(bias, output) && Array.isArray(weight) && weight.length === output &&
                        weight.every(row => vector(row, input));
                }), "Invalid fitted affine shapes");
            }
        }
        check(same(fixtures.map(fixture => fixture.fixture_id), fixtureIds), "Invalid fixture identities");
        for (const fixture of fixtures) {
            check(fixture.nodes.length === 64 && fixture.nodes.every(row =>
                vector(row, 7) && row[0] > 0 && row[1] > 0 && row.slice(3).every(value => value === 0 || value === 1) &&
                row.slice(3).reduce((sum, flag) => sum + flag, 0) === 1), "Invalid fixture feature rows");
            const intact = graphDegrees(fixture.intact_edges);
            check(intact.filter(degree => degree === 2).length === 4 &&
                intact.filter(degree => degree === 3).length === 24 &&
                intact.filter(degree => degree === 4).length === 36, "Invalid grid degree distribution");
            check(same(intact, graphDegrees(fixture.shuffled_edges)), "Shuffle changed node degrees");
        }
    }

    const qualification = "synthetic_research_only";
    const withheld = (reason, message) => ({ status: "withheld", qualification, reason, message });

    function createSyn03(fitted, fixtures, forward, provenance) {
        checkInputs(fixtures, fitted);
        check(typeof forward === "function", "Missing numerical engine");
        function predict(request) {
            if (!fields(request, ["fixture_id", "node_index"], ["edit"]) ||
                typeof request.fixture_id !== "string" ||
                !Number.isInteger(request.node_index) || request.node_index < 0 || request.node_index >= 64) {
                return withheld("invalid_request", "Select one synthetic fixture and a node from 0 to 63.");
            }
            const fixture = fixtures.find(candidate => candidate.fixture_id === request.fixture_id);
            if (!fixture) return withheld("unknown_fixture", "Select an authorized validation fixture.");
            const node = request.node_index;
            const rows = fixture.nodes.slice();
            if (Object.hasOwn(request, "edit")) {
                const edit = request.edit;
                if (!fields(edit, [...inputs, "class"]) || !inputs.every(name => finite(edit[name])) ||
                    !classes.includes(edit.class)) {
                    return withheld("invalid_input", "Use three finite numeric inputs and one synthetic class.");
                }
                rows[node] = [...inputs.map(name => edit[name]), ...classes.map(name => Number(name === edit.class))];
            }
            if (inputs.some((_, index) => rows[node][index] < fitted.minimum[index] || rows[node][index] > fitted.maximum[index])) {
                return withheld("out_of_training_bounds", "Prediction withheld. A selected feature is outside the training marginal range.");
            }
            const predictions = {};
            const activations = {};
            try {
                for (const mode of modes) {
                    const edges = mode === "sage" ? fixture.intact_edges : mode === "sage_shuffled" ? fixture.shuffled_edges : [];
                    const outputs = fitted.models[mode].map(model => forward(model, rows, edges));
                    const by_seed_m3 = Object.fromEntries(outputs.map((result, index) => [seeds[index], result.volume[node]]));
                    check(Object.values(by_seed_m3).every(finite), "Nonfinite volume");
                    predictions[mode] = { ensemble_m3: Object.values(by_seed_m3).reduce((sum, value) => sum + value, 0) / seeds.length,
                        by_seed_m3 };
                    activations[mode] = outputs[0].activations.slice(0, -1).map(layer => layer[node]);
                    check(activations[mode].every(layer => layer.every(finite)), "Nonfinite activation");
                }
            } catch {
                return withheld("inference_failed", "Numerical inference was unavailable. No prediction was displayed.");
            }
            return { status: "ok", qualification, unit: "m3", fixture_id: fixture.fixture_id, node_index: node,
                predictions, activations_seed_31: activations,
                applicability: "Selected values are within training marginal bounds. This gives no joint or real-project applicability.",
                provenance };
        }
        return { predict };
    }

    const api = { createSyn03, checkInputs };
    if (typeof module !== "undefined" && module.exports) module.exports = api;
    else root.Syn03Component = api;
})(globalThis);
