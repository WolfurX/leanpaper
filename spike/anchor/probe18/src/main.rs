use litesvm::LiteSVM;
fn main() {
    for f in ["v0.so", "v3.so"] {
        let bytes = std::fs::read(format!("{}/{}", env!("CARGO_MANIFEST_DIR"), f)).unwrap();
        let mut svm = LiteSVM::new();
        let id = solana_pubkey::Pubkey::new_unique();
        println!("{f}: add_program -> {:?}", svm.add_program(id, &bytes).map(|_| "ok"));
    }
}
