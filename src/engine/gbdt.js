// Scores rows with a LightGBM model exported by Booster.dump_model() (the JSON written by tools/ltr/train_expedia.py).
// A LambdaMART ranker is a sum of decision trees, so scoring is a walk down each tree. Numeric splits only.
//
// Missing values follow LightGBM's rules: with missing_type "NaN" a missing value goes the tree's default way;
// with "Zero" a zero (or missing) value does; with "None" a missing value is read as zero.
const ZERO = 1e-35;

function leaf(node, x) {
  let n = node;
  while (n.leaf_value === undefined) {
    if (n.decision_type !== '<=') throw new Error(`unsupported split type ${n.decision_type}`);
    let v = x[n.split_feature];
    if (v == null || Number.isNaN(v)) v = n.missing_type === 'NaN' ? NaN : 0;
    const missing = (n.missing_type === 'NaN' && Number.isNaN(v)) || (n.missing_type === 'Zero' && Math.abs(v) <= ZERO);
    n = (missing ? n.default_left : v <= n.threshold) ? n.left_child : n.right_child;
  }
  return n.leaf_value;
}

/** A scoring function for one exported model. Rows are arrays in the model's feature order (null = missing). */
export function gbdtScorer(model) {
  if (!model?.tree_info?.length) throw new Error('not a LightGBM model dump');
  if ((model.num_class ?? 1) !== 1) throw new Error('only single-output models are supported');
  const trees = model.tree_info.map((t) => t.tree_structure);
  const avg = !!model.average_output;
  const score = (x) => { let s = 0; for (const t of trees) s += leaf(t, x); return avg ? s / trees.length : s; };
  return { features: model.feature_names, trees: trees.length, score };
}
