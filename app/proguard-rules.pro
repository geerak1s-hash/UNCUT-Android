-keep class com.uncut.music.WebAppInterface { *; }
-keepclassmembers class com.uncut.music.WebAppInterface {
    @android.webkit.JavascriptInterface <methods>;
}
