# Experiment notebooks

[RoadVision_AI_research.ipynb](RoadVision_AI_research.ipynb) records the Colab research workflow for dataset preparation, HOG and LBP baselines, ResNet18 representations, PCA, ensembles, Faster R-CNN and evaluation.

To reproduce historical runs, obtain the authorized dataset and split manifests, original experiment artifacts and the notebook environment used for the run. Review the notebook's Colab and Drive path setup in a local copy before executing cells. Several cells train models or write checkpoints and exports. Use a separate working directory when reproducing results.

The [evaluation notes](../docs/README.md) define each split and explain model selection. The [results CSV](../results/selected-test-metrics.csv) records the selected scores and source export names.
