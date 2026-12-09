// Piper voices from the sherpa-onnx "tts-models" release, int8 builds, each pinned by sha256.
// The release lists no voice for bg, hr, et or mt; those fall back to macOS voices.
export type NeuralVoice = { name: string; sha256: string };

export const NEURAL_VOICES: Readonly<Record<string, NeuralVoice>> = {
  cs: { name: "vits-piper-cs_CZ-jirka-medium-int8", sha256: "45377b35ce823eaac5d76a5530b48fb5ad386a4e07db6ff36aa7c417d6bd0a6d" },
  da: { name: "vits-piper-da_DK-talesyntese-medium-int8", sha256: "83c5b433e97c86109d659d7adcfc865bdf5bc570baa1e1ce8357f4fbf7346a7e" },
  nl: { name: "vits-piper-nl_NL-alex-medium-int8", sha256: "ea4f024bf5e113435d70d828586b9f7153100d8365eb8d93236ccaf069045bb9" },
  en: { name: "vits-piper-en_US-lessac-high-int8", sha256: "f06e85ae07ca11adae6d3b8cedff4b600fa1181a354f1f86779866b86b2fdb33" },
  fi: { name: "vits-piper-fi_FI-harri-medium-int8", sha256: "b69b4c4465787dd4b9778d16b812ed7577a4051551cd87b88e0762309499c3c5" },
  fr: { name: "vits-piper-fr_FR-siwis-medium-int8", sha256: "3909cff9b3cfd4820c66aa13bf554315c82e34899c161f0b446ece372bc4b5ec" },
  de: { name: "vits-piper-de_DE-thorsten-high-int8", sha256: "cc6f0abde2b9d5811c9e692b0f625c3de2a0687383fd4a571f547e6dd0ca4823" },
  el: { name: "vits-piper-el_GR-rapunzelina-low-int8", sha256: "1fbab58d6380dda2a392ef531de89e8d1202d2dca804db7ebcff5be2b30c823a" },
  hu: { name: "vits-piper-hu_HU-anna-medium-int8", sha256: "23f9e9fd59ae28fe04796c84079ed1bcf474e1bd35b97c55447fcc3c4e5e42e1" },
  it: { name: "vits-piper-it_IT-paola-medium-int8", sha256: "2b975ed305391c056944a4dde67ee754dd824099503a860295bb4c1d724662d8" },
  lv: { name: "vits-piper-lv_LV-aivars-medium-int8", sha256: "33d6906f054406856d6ef0f89b01fdc2648f273322129a989b10ea7a04523f42" },
  lt: { name: "vits-piper-lt_LT-ingute-medium-int8", sha256: "18005f548a35ba886a8c98d33d335626acc7a6a9406d97014310774e181c8813" },
  pl: { name: "vits-piper-pl_PL-gosia-medium-int8", sha256: "72acac4c4b031725c41a61b3af0314a3d30e1ec2cd83ee410ea5f9e6d2d9d4fb" },
  pt: { name: "vits-piper-pt_BR-faber-medium-int8", sha256: "dbc8b1d7d729fd417ea78a350ed35696c928770ac93513d3f507bd4e88eee3fd" },
  ro: { name: "vits-piper-ro_RO-mihai-medium-int8", sha256: "1f41b684fb4640d1b79f750f1581647f8737b24ff5daf8d7c5fd5ad6d1761499" },
  ru: { name: "vits-piper-ru_RU-irina-medium-int8", sha256: "b0000a509f7551a80742eed5c43b8eb03f469cb9f0a42f6feee96ce0da0ebab8" },
  sk: { name: "vits-piper-sk_SK-lili-medium-int8", sha256: "5adc2ac5af88630cf305da68ba9cfd656e4b72e7f8c7d2deb2f641ef1d740096" },
  sl: { name: "vits-piper-sl_SI-artur-medium-int8", sha256: "073e747f6d23db2c67b62230b2fe6fd5e72ca9f89651d5329a4bdd0b43c2bd05" },
  es: { name: "vits-piper-es_ES-sharvard-medium-int8", sha256: "bf5507cbdedea650365bd6175b3164a8ecca5847533ddf97afcba9d76ea599d1" },
  sv: { name: "vits-piper-sv_SE-lisa-medium-int8", sha256: "8197eb923bd25b7801e594733fe4945f4cc86d7148339e696a3eb8758fc7162a" },
  uk: { name: "vits-piper-uk_UA-lada-x_low-int8", sha256: "5ba331ec01c811d605951c30ad7f9f57dfe87aaaefb9295c83012867db14a91a" },
};
