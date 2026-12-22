import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'meshoptimizer/decoder';

/** 모델은 tools/assets/compress.mjs가 meshopt로 압축한다. 해제기가 없으면 불러오기에 실패한다. */
export const gltfLoader = (): GLTFLoader => new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
