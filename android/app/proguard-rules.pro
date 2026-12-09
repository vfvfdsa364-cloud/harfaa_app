-keep class com.google.android.play.core.integrity.** { *; }
-keepclassmembers class com.harfaa.app.HarfaaAlert {
    @android.webkit.JavascriptInterface <methods>;
}

# Release code protection & obfuscation
-repackageclasses 'h'
-allowaccessmodification
-renamesourcefileattribute Harfaa
-keepattributes SourceFile,LineNumberTable

# Strip verbose debug logs in release AAB
-assumenosideeffects class android.util.Log {
    public static boolean isLoggable(java.lang.String, int);
    public static int v(...);
    public static int d(...);
    public static int i(...);
}
