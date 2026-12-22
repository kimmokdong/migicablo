/** 텍스처와 모델의 주소. 파일 내용이 바뀌면 버전도 바뀌어, 브라우저가 오래 보관해도(public/_headers) 낡은 파일을 쓰지 않는다. */
export const assetUrl = (path: string): string => `${import.meta.env.BASE_URL}assets/${path}?v=${__ASSET_VERSION__}`;
