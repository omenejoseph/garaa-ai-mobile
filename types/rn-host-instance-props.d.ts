import "react-native";

/**
 * RN types model many host components as `class X extends Constructor<NativeMethods> & typeof …`,
 * which drops `props` from the instance type. React 19’s JSX attribute check requires it.
 */
declare module "react-native" {
  interface View {
    props: any;
  }
  interface Text {
    props: any;
  }
  interface Image {
    props: any;
  }
  interface ImageBackground {
    props: any;
  }
  interface TextInput {
    props: any;
  }
  interface ScrollView {
    props: any;
  }
  interface ActivityIndicator {
    props: any;
  }
  interface Switch {
    props: any;
  }
  interface KeyboardAvoidingView {
    props: any;
  }
  interface TouchableWithoutFeedback {
    props: any;
  }
  interface TouchableNativeFeedback {
    props: any;
  }
  interface RefreshControl {
    props: any;
  }
  interface SafeAreaView {
    props: any;
  }
  interface DrawerLayoutAndroid {
    props: any;
  }
  interface ProgressBarAndroid {
    props: any;
  }
}
