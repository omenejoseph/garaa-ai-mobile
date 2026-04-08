import "react";

/**
 * React Native host components (View, Text, …) are typed as
 * `Constructor<NativeMethods> & typeof SomeComponent`, which is not assignable to
 * React 19’s default class branch of JSXElementConstructor
 * (`new (props: any) => Component`). Widening the constructor return fixes JSX
 * checking without changing runtime behavior.
 */
declare module "react" {
  namespace React {
    type JSXElementConstructor<P> =
      | ((props: P) => any)
      | (new (props: P, ...args: any[]) => any);
  }
}
