@tool
extends EditorPlugin

const AUTOLOAD_NAME := "OrzSDK"
const AUTOLOAD_PATH := "res://addons/orz_sdk/orz_sdk.gd"


func _enter_tree() -> void:
	add_autoload_singleton(AUTOLOAD_NAME, AUTOLOAD_PATH)


func _exit_tree() -> void:
	remove_autoload_singleton(AUTOLOAD_NAME)
