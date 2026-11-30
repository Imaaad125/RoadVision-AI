interface ResearchFigure {
  id: number
  title: string
  category: string
  filename: string
  width: number
  height: number
  size: number
  sha256: string
  split: string
  alt: string
  caption: string
}

export const researchFigures: readonly ResearchFigure[] = [
  {
    id: 1,
    title: "Classification model comparison",
    category: "Classification",
    filename: "classification-leaderboard.png",
    width: 2322,
    height: 1597,
    size: 125916,
    sha256: "0bf7a6c72139fc967ae71e928704d961e5caec97b7dd96059b5c68660587b8b2",
    split: "Original test · 431 images",
    alt: "Horizontal bars rank 12 classification configurations by original-test Macro F1.",
    caption: "The original-test leaderboard compares historical and current experiments. The four-model fusion leads this comparison. The selected three-model fusion was chosen before the test evaluation.",
  },
  {
    id: 2,
    title: "ResNet18 fusion per-class performance",
    category: "Classification",
    filename: "classification-per-class.png",
    width: 1497,
    height: 940,
    size: 98441,
    sha256: "b3b07abe2ba69a4efb95137ae8ab76f3a965478855d4ecb5e6baf6d0ea31ab32",
    split: "Original test · 431 images",
    alt: "Heatmap of test F1 for each damage label and NO_DAMAGE across ResNet18 configurations.",
    caption: "Compare performance across the four damage classes and NO_DAMAGE. Per-label F1 exposes weaknesses that pooled scores can hide.",
  },
  {
    id: 3,
    title: "ResNet18 fusion confusion matrices",
    category: "Confusion matrices",
    filename: "fusion-confusion-matrices.png",
    width: 2374,
    height: 954,
    size: 77459,
    sha256: "82ba448ce0fd00f838c57995da9c20ee489ce3f80ad15fa43213fc208339c964",
    split: "Original test · 431 images",
    alt: "Five binary confusion matrices for each of the three- and four-model ResNet18 fusions.",
    caption: "Each label has a separate 2 × 2 count matrix. Rows are the reference labels and columns are predictions. Compare misses and false alarms across the two fusions.",
  },
  {
    id: 4,
    title: "Advanced ensemble confusion matrices",
    category: "Confusion matrices",
    filename: "ensemble-confusion-matrices.png",
    width: 2325,
    height: 2044,
    size: 177247,
    sha256: "d884e616cd8db0917ead9b9ea80b0cffa20743a3f3938373e94e2ec861bddfbc",
    split: "Original test · 431 images",
    alt: "Binary confusion matrices by label for optimized forests, boosting, stacking and two ResNet18 fusions.",
    caption: "The rows compare historical experiments with both fusion configurations on the same test split. Count sizes reflect class imbalance.",
  },
  {
    id: 5,
    title: "Advanced ensemble evaluation",
    category: "Advanced ensembles",
    filename: "advanced-ensemble-comparison.png",
    width: 2063,
    height: 1416,
    size: 143970,
    sha256: "82a6ea66856bae517ebea36ce6587c8f9c836162d69dc557eeb97eeaf7491c4c",
    split: "Original test · 431 images",
    alt: "Test Macro F1, Micro F1 and damage recall across ensemble configurations.",
    caption: "Boosting, out-of-fold stacking, and random forests are research comparisons. The three-model weighted fusion remains the selected classifier.",
  },
  {
    id: 6,
    title: "Faster R-CNN detection comparison",
    category: "Object detection",
    filename: "detection-comparison.png",
    width: 2224,
    height: 789,
    size: 68659,
    sha256: "7e49708639d672aa07e6d544824dfe920a559b34e8e0bb2bd63a8068b89709bd",
    split: "Original and scene-filtered test",
    alt: "Overall and per-class test average precision for Faster R-CNN V2 and overall scores for the previous detector.",
    caption: "The V2 panels separate the original 431-image test from the 413-image scene-filtered sensitivity check. The previous detector provides historical context.",
  },
  {
    id: 7,
    title: "Faster R-CNN V2 training history",
    category: "Training",
    filename: "detection-training-history.png",
    width: 2382,
    height: 787,
    size: 124487,
    sha256: "5136b9eef12ceeb229c8913347a9a79e29844b8f61329d500a238236d23aaece",
    split: "Training and validation",
    alt: "Faster R-CNN V2 loss over training epochs and validation average precision, with the selected epoch marked.",
    caption: "The loss curve is from training and the precision curves are from validation. The manifest links no numerical training-history source, so the plotted series still need verification.",
  },
  {
    id: 8,
    title: "HOG PCA explained variance",
    category: "PCA",
    filename: "hog-pca-explained-variance.png",
    width: 2000,
    height: 1200,
    size: 82295,
    sha256: "862fe2383633f60d9bec6bdd244d5e38ffab71fc1e486ceca6c142be6bf8db49",
    split: "Training features only",
    alt: "Cumulative variance explained by HOG principal components with a 90% reference line.",
    caption: "The training-only PCA export reports that 100 components retain 48.14% of HOG feature variance. The 90% line is a reference target.",
  },
  {
    id: 9,
    title: "Learned representation PCA variance",
    category: "PCA",
    filename: "resnet-pca-explained-variance.png",
    width: 1742,
    height: 936,
    size: 93977,
    sha256: "d407d1743fce403ca778fa8280a9bc0e01886345c59465fe9bf48642931b9911",
    split: "Training feature analysis",
    alt: "Cumulative variance curves for ResNet18 embeddings and HOG, with 210 components marked.",
    caption: "The linked representation export confirms the 210-component ResNet18 configuration. It does not include the full numerical series for the plotted curves.",
  },
  {
    id: 10,
    title: "Scene-filtered classification evaluation",
    category: "Dataset integrity",
    filename: "scene-filtered-evaluation.png",
    width: 2701,
    height: 947,
    size: 104523,
    sha256: "228b911824c6a9c06ddccd121af14da86a878f78599f9d56bbf144d4f3aebb0b",
    split: "Original 431 vs scene-filtered 413 images",
    alt: "Side-by-side original and scene-filtered Macro F1 and Micro F1 for selected classifiers.",
    caption: "This sensitivity check excludes 18 flagged test images. It does not establish scene independence or external performance.",
  },
]

export async function verifyResearchFigure(file: File) {
  const figure = researchFigures.find((item) => item.filename === file.name && item.size === file.size)
  if (!figure) return undefined

  const hash = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
  const hex = Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('')
  return hex === figure.sha256 ? figure : undefined
}
