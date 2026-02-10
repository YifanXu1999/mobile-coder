import { StyleSheet } from "react-native";

export const appStyles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "#ecf2fa"
  },
  shell: {
    flex: 1,
    flexDirection: "row"
  },
  main: {
    flex: 1
  },
  mainExpandedInset: {
    paddingRight: 6
  },
  mainWithFloatingButton: {
    paddingBottom: 72
  },
  floatingChatButton: {
    position: "absolute",
    bottom: 16,
    alignSelf: "center",
    backgroundColor: "#0f172a",
    borderRadius: 999,
    paddingHorizontal: 22,
    paddingVertical: 12,
    zIndex: 20
  },
  floatingChatButtonText: {
    color: "#f8faff",
    fontWeight: "700",
    fontSize: 16
  }
});
