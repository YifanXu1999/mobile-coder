import { ScrollView, StyleSheet, Text, View } from "react-native";

type FilePreviewPanelProps = {
  selectedPath: string;
  fileContent: string;
};

export function FilePreviewPanel({ selectedPath, fileContent }: FilePreviewPanelProps) {
  return (
    <View style={styles.panel}>
      <Text style={styles.fileName}>{selectedPath || "Select a file"}</Text>
      <ScrollView
        style={styles.fileContent}
        contentContainerStyle={styles.fileContentVertical}
        showsVerticalScrollIndicator
        nestedScrollEnabled
        keyboardShouldPersistTaps="handled"
      >
        <ScrollView
          style={styles.fileHorizontalScroll}
          horizontal
          contentContainerStyle={styles.fileContentHorizontal}
          showsHorizontalScrollIndicator
          showsVerticalScrollIndicator={false}
          directionalLockEnabled
          nestedScrollEnabled
        >
          <Text style={styles.codeBlock}>{fileContent || "// file content appears here"}</Text>
        </ScrollView>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    flex: 1,
    padding: 12
  },
  fileName: {
    marginBottom: 6,
    color: "#334155",
    fontWeight: "600"
  },
  fileContent: {
    flex: 1,
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 8,
    backgroundColor: "#ffffff"
  },
  fileContentVertical: {
    flexGrow: 1
  },
  fileHorizontalScroll: {
    flex: 1
  },
  fileContentHorizontal: {
    minWidth: "100%",
    flexGrow: 1
  },
  codeBlock: {
    padding: 10,
    fontSize: 12,
    lineHeight: 18,
    backgroundColor: "#fff",
    color: "#0f172a",
    fontFamily: "monospace"
  }
});
