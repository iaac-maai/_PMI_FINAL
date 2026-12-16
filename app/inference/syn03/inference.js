"use strict";
// Pure numerical forward pass shared by offline browsers and the parity test.
function neuralForward(model, nodes, edges) {
    let h = nodes.map(row => row.map((v, j) => (v - model.mean[j]) / model.scale[j]));
    const neighbors = nodes.map(() => []);
    for (const [u, v] of edges) {
        neighbors[u].push(v);
        neighbors[v].push(u);
    }
    const activations = [];
    for (let layer = 0; layer < model.layers.length; layer++) {
        let inputs = h;
        const final = layer === model.layers.length - 1;
        if (!final && model.mode !== "mlp") {
            inputs = h.map((node, i) => {
                const mean = Array(node.length).fill(0);
                for (const j of neighbors[i]) for (let k = 0; k < mean.length; k++) mean[k] += h[j][k];
                if (neighbors[i].length) for (let k = 0; k < mean.length; k++) mean[k] /= neighbors[i].length;
                return node.concat(mean);
            });
        }
        const spec = model.layers[layer];
        h = inputs.map(node => spec.weight.map((weights, ou) => {
            let value = spec.bias[ou];
            for (let k = 0; k < weights.length; k++) value += weights[k] * node[k];
            return final ? value : Math.max(0, value);
        }));
        activations.push(h);
    }
    return { volume: h.map(row => row[0] * model.target_scale + model.target_mean), activations };
}
if (typeof module !== "undefined" && module.exports) module.exports = { neuralForward };
