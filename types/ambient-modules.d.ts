declare module "@react-native/assets-registry/registry" {
  const registry: {
    registerAsset: (asset: {
      __packager_asset: boolean;
      fileSystemLocation: string;
      httpServerLocation: string;
      scales: number[];
      hash: string;
      name: string;
      type: string;
    }) => number;
    getAssetByID: (id: number) => {
      __packager_asset: boolean;
      fileSystemLocation: string;
      httpServerLocation: string;
      scales: number[];
      hash: string;
      name: string;
      type: string;
    };
  };
  export = registry;
}

declare module "react-native/Libraries/Image/resolveAssetSource" {
  import type { ImageSourcePropType } from "react-native";
  export default function resolveAssetSource(source: ImageSourcePropType): {
    width: number;
    height: number;
    scale: number;
    uri: string;
    body?: string;
  } | null | undefined;
}

declare module "react-native/Libraries/Image/AssetSourceResolver" {
  export default class AssetSourceResolver {
    constructor(serverUrl: string, jsbundleUrl: string, asset: object);
    defaultAsset(): object;
  }
}

declare module "invariant" {
  function invariant(condition: unknown, format?: string, ...args: unknown[]): asserts condition;
  export default invariant;
}
