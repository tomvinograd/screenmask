# How det2.onnx / rec2.onnx were made
From PaddlePaddle/PP-OCRv5_mobile_det_onnx and en_PP-OCRv5_mobile_rec_onnx (Hugging Face, Apache-2.0):
1. python `onnx`: remove graph inputs that are initializers, set ir_version to at least 8, save.
2. `onnxruntime-node` 1.31.1: InferenceSession.create with graphOptimizationLevel 'extended' and optimizedModelFilePath.
Same output as the originals; loading takes about 30% less time. The app loads them with optimization 'disabled'.
