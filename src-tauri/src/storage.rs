use crate::models::AppStore;
use std::fs;
use std::path::PathBuf;

const APP_DIR_NAME: &str = "com.venom.rundock";
const STORE_FILE_NAME: &str = "store.json";

pub fn store_path() -> Result<PathBuf, String> {
    let base = dirs::data_dir()
        .or_else(dirs::home_dir)
        .ok_or_else(|| "无法获取系统应用数据目录".to_string())?;
    let dir = base.join(APP_DIR_NAME);
    if !dir.exists() {
        fs::create_dir_all(&dir).map_err(|e| format!("创建数据目录失败: {}", e))?;
    }
    Ok(dir.join(STORE_FILE_NAME))
}

pub fn load_store() -> AppStore {
    let Ok(path) = store_path() else {
        return AppStore::default();
    };
    if !path.exists() {
        return AppStore::default();
    }
    match fs::read_to_string(&path) {
        Ok(content) => serde_json::from_str::<AppStore>(&content).unwrap_or_default(),
        Err(_) => AppStore::default(),
    }
}

pub fn save_store(store: &AppStore) -> Result<(), String> {
    let path = store_path()?;
    let tmp_path = path.with_extension("json.tmp");
    let json = serde_json::to_string_pretty(store)
        .map_err(|e| format!("序列化配置失败: {}", e))?;
    fs::write(&tmp_path, json).map_err(|e| format!("写入临时配置文件失败: {}", e))?;
    #[cfg(target_os = "windows")]
    {
        if path.exists() {
            let _ = fs::remove_file(&path);
        }
    }
    fs::rename(&tmp_path, &path).map_err(|e| format!("原子保存配置文件失败: {}", e))?;
    Ok(())
}
