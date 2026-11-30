# Keep Firebase AI Logic, Firestore POJOs, and SiteSight model classes intact if R8 is enabled.
-keepattributes Signature,InnerClasses,EnclosingMethod
-keep class com.sitesight.hybrid.model.** { *; }
-keepclassmembers class com.google.firebase.** { *; }
