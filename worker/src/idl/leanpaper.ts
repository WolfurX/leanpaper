/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/leanpaper.json`.
 */
export type Leanpaper = {
  "address": "FTcSzguz6RgGBZ5MsVwCL66h7zjLqJDQiULbudojQUMn",
  "metadata": {
    "name": "leanpaper",
    "version": "0.1.0",
    "spec": "0.1.0",
    "description": "lean paper: binary options against one house pool"
  },
  "instructions": [
    {
      "name": "acceptAdmin",
      "discriminator": [
        112,
        42,
        45,
        90,
        116,
        181,
        13,
        170
      ],
      "accounts": [
        {
          "name": "pendingAdmin",
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        }
      ],
      "args": []
    },
    {
      "name": "claim",
      "discriminator": [
        62,
        198,
        214,
        193,
        213,
        159,
        108,
        210
      ],
      "accounts": [
        {
          "name": "rentPayer",
          "writable": true,
          "signer": true
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "pool",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  111,
                  111,
                  108
                ]
              }
            ]
          }
        },
        {
          "name": "vault",
          "writable": true
        },
        {
          "name": "usdcMint"
        },
        {
          "name": "tokenMint",
          "writable": true
        },
        {
          "name": "expiry",
          "writable": true,
          "relations": [
            "position"
          ]
        },
        {
          "name": "position",
          "writable": true
        },
        {
          "name": "positionRentPayer",
          "writable": true
        },
        {
          "name": "owner"
        },
        {
          "name": "ownerUsdc",
          "writable": true,
          "optional": true,
          "pda": {
            "seeds": [
              {
                "kind": "account",
                "path": "owner"
              },
              {
                "kind": "account",
                "path": "tokenProgram"
              },
              {
                "kind": "account",
                "path": "usdcMint"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89
              ]
            }
          }
        },
        {
          "name": "ownerLean",
          "writable": true,
          "optional": true,
          "pda": {
            "seeds": [
              {
                "kind": "account",
                "path": "owner"
              },
              {
                "kind": "account",
                "path": "token2022Program"
              },
              {
                "kind": "account",
                "path": "tokenMint"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89
              ]
            }
          }
        },
        {
          "name": "tokenProgram"
        },
        {
          "name": "token2022Program",
          "address": "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"
        },
        {
          "name": "associatedTokenProgram",
          "address": "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "claimRewards",
      "discriminator": [
        4,
        144,
        132,
        71,
        116,
        23,
        151,
        80
      ],
      "accounts": [
        {
          "name": "rentPayer",
          "writable": true,
          "signer": true
        },
        {
          "name": "owner",
          "signer": true
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "pool",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  111,
                  111,
                  108
                ]
              }
            ]
          }
        },
        {
          "name": "usdcMint"
        },
        {
          "name": "vault",
          "writable": true
        },
        {
          "name": "stake",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  116,
                  97,
                  107,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "owner"
              }
            ]
          }
        },
        {
          "name": "ownerUsdc",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "account",
                "path": "owner"
              },
              {
                "kind": "account",
                "path": "tokenProgram"
              },
              {
                "kind": "account",
                "path": "usdcMint"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89
              ]
            }
          }
        },
        {
          "name": "tokenProgram"
        },
        {
          "name": "associatedTokenProgram",
          "address": "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "closeExpiry",
      "discriminator": [
        206,
        95,
        209,
        130,
        26,
        253,
        166,
        109
      ],
      "accounts": [
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "pool",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  111,
                  111,
                  108
                ]
              }
            ]
          }
        },
        {
          "name": "volAuthority",
          "writable": true
        },
        {
          "name": "expiry",
          "writable": true
        }
      ],
      "args": []
    },
    {
      "name": "closeStake",
      "discriminator": [
        92,
        229,
        76,
        76,
        25,
        26,
        189,
        239
      ],
      "accounts": [
        {
          "name": "owner",
          "signer": true
        },
        {
          "name": "stake",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  116,
                  97,
                  107,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "owner"
              }
            ]
          }
        },
        {
          "name": "stakeRentPayer",
          "writable": true
        }
      ],
      "args": []
    },
    {
      "name": "createExpiry",
      "discriminator": [
        254,
        33,
        159,
        67,
        222,
        246,
        34,
        27
      ],
      "accounts": [
        {
          "name": "volAuthority",
          "writable": true,
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "market",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  97,
                  114,
                  107,
                  101,
                  116
                ]
              },
              {
                "kind": "const",
                "value": [
                  66,
                  84,
                  67
                ]
              }
            ]
          }
        },
        {
          "name": "priceUpdate",
          "optional": true
        },
        {
          "name": "lazerProgram",
          "optional": true,
          "address": "pytd2yyk641x7ak7mkaasSJVXh6YYZnC7wTmtgAyxPt"
        },
        {
          "name": "lazerStorage",
          "optional": true,
          "address": "3rdJbqfnagQ4yx9HXJViD4zc4xpiSqmFsKpPuSCQVyQL"
        },
        {
          "name": "lazerTreasury",
          "writable": true,
          "optional": true
        },
        {
          "name": "instructionsSysvar",
          "optional": true,
          "address": "Sysvar1nstructions1111111111111111111111111"
        },
        {
          "name": "pool",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  111,
                  111,
                  108
                ]
              }
            ]
          }
        },
        {
          "name": "expiry",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  101,
                  120,
                  112,
                  105,
                  114,
                  121
                ]
              },
              {
                "kind": "account",
                "path": "market"
              },
              {
                "kind": "arg",
                "path": "ts"
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "ts",
          "type": "i64"
        },
        {
          "name": "base",
          "type": "u64"
        },
        {
          "name": "step",
          "type": "u64"
        },
        {
          "name": "lazerMessage",
          "type": "bytes"
        }
      ]
    },
    {
      "name": "createMarket",
      "discriminator": [
        103,
        226,
        97,
        235,
        200,
        188,
        251,
        254
      ],
      "accounts": [
        {
          "name": "admin",
          "writable": true,
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "market",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  97,
                  114,
                  107,
                  101,
                  116
                ]
              },
              {
                "kind": "const",
                "value": [
                  66,
                  84,
                  67
                ]
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "spotSource",
          "type": {
            "defined": {
              "name": "spotSource"
            }
          }
        },
        {
          "name": "settleMode",
          "type": {
            "defined": {
              "name": "settleMode"
            }
          }
        },
        {
          "name": "coreFeedId",
          "type": {
            "array": [
              "u8",
              32
            ]
          }
        },
        {
          "name": "lazerFeedId",
          "type": "u32"
        },
        {
          "name": "expo",
          "type": "i32"
        },
        {
          "name": "settleMaxConfBp",
          "type": "u32"
        },
        {
          "name": "settleWindowS",
          "type": "u32"
        }
      ]
    },
    {
      "name": "depositLp",
      "discriminator": [
        83,
        107,
        16,
        26,
        26,
        20,
        130,
        56
      ],
      "accounts": [
        {
          "name": "depositor",
          "signer": true
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "pool",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  111,
                  111,
                  108
                ]
              }
            ]
          }
        },
        {
          "name": "usdcMint"
        },
        {
          "name": "vault",
          "writable": true
        },
        {
          "name": "depositorUsdc",
          "writable": true
        },
        {
          "name": "tokenProgram"
        }
      ],
      "args": [
        {
          "name": "amount",
          "type": "u64"
        }
      ]
    },
    {
      "name": "faucet",
      "discriminator": [
        0,
        98,
        59,
        30,
        144,
        142,
        113,
        12
      ],
      "accounts": [
        {
          "name": "rentPayer",
          "writable": true,
          "signer": true
        },
        {
          "name": "owner",
          "signer": true
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "pool",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  111,
                  111,
                  108
                ]
              }
            ]
          }
        },
        {
          "name": "usdcMint",
          "writable": true
        },
        {
          "name": "user",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  117,
                  115,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "owner"
              }
            ]
          }
        },
        {
          "name": "ownerUsdc",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "account",
                "path": "owner"
              },
              {
                "kind": "account",
                "path": "tokenProgram"
              },
              {
                "kind": "account",
                "path": "usdcMint"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89
              ]
            }
          }
        },
        {
          "name": "tokenProgram"
        },
        {
          "name": "associatedTokenProgram",
          "address": "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "initialize",
      "discriminator": [
        175,
        175,
        109,
        31,
        13,
        152,
        155,
        237
      ],
      "accounts": [
        {
          "name": "authority",
          "writable": true,
          "signer": true
        },
        {
          "name": "program",
          "address": "FTcSzguz6RgGBZ5MsVwCL66h7zjLqJDQiULbudojQUMn"
        },
        {
          "name": "programData"
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "pool",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  111,
                  111,
                  108
                ]
              }
            ]
          }
        },
        {
          "name": "usdcMint",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  117,
                  115,
                  100,
                  99
                ]
              }
            ]
          }
        },
        {
          "name": "vault",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              }
            ]
          }
        },
        {
          "name": "tokenMint",
          "docs": [
            "mint (SPEC 4.5)."
          ],
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  108,
                  101,
                  97,
                  110
                ]
              }
            ]
          }
        },
        {
          "name": "tokenProgram"
        },
        {
          "name": "token2022Program",
          "address": "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "params",
          "type": {
            "defined": {
              "name": "params"
            }
          }
        },
        {
          "name": "seedAmount",
          "type": "u64"
        }
      ]
    },
    {
      "name": "openPosition",
      "discriminator": [
        135,
        128,
        47,
        77,
        15,
        152,
        240,
        49
      ],
      "accounts": [
        {
          "name": "rentPayer",
          "writable": true,
          "signer": true
        },
        {
          "name": "owner",
          "signer": true
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "pool",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  111,
                  111,
                  108
                ]
              }
            ]
          }
        },
        {
          "name": "market",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  97,
                  114,
                  107,
                  101,
                  116
                ]
              },
              {
                "kind": "const",
                "value": [
                  66,
                  84,
                  67
                ]
              }
            ]
          },
          "relations": [
            "expiry"
          ]
        },
        {
          "name": "expiry",
          "writable": true
        },
        {
          "name": "priceUpdate",
          "optional": true
        },
        {
          "name": "lazerProgram",
          "optional": true,
          "address": "pytd2yyk641x7ak7mkaasSJVXh6YYZnC7wTmtgAyxPt"
        },
        {
          "name": "lazerStorage",
          "optional": true,
          "address": "3rdJbqfnagQ4yx9HXJViD4zc4xpiSqmFsKpPuSCQVyQL"
        },
        {
          "name": "lazerTreasury",
          "writable": true,
          "optional": true
        },
        {
          "name": "instructionsSysvar",
          "optional": true,
          "address": "Sysvar1nstructions1111111111111111111111111"
        },
        {
          "name": "user",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  117,
                  115,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "owner"
              }
            ]
          }
        },
        {
          "name": "position",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  111,
                  115
                ]
              },
              {
                "kind": "account",
                "path": "owner"
              },
              {
                "kind": "account",
                "path": "user.nextSeq",
                "account": "user"
              }
            ]
          }
        },
        {
          "name": "usdcMint"
        },
        {
          "name": "ownerUsdc",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "account",
                "path": "owner"
              },
              {
                "kind": "account",
                "path": "tokenProgram"
              },
              {
                "kind": "account",
                "path": "usdcMint"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89
              ]
            }
          }
        },
        {
          "name": "vault",
          "writable": true
        },
        {
          "name": "tokenProgram"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "side",
          "type": "u8"
        },
        {
          "name": "strikeIdx",
          "type": "u8"
        },
        {
          "name": "stake",
          "type": "u64"
        },
        {
          "name": "minPayout",
          "type": "u64"
        },
        {
          "name": "lazerMessage",
          "type": "bytes"
        }
      ]
    },
    {
      "name": "pauseOpen",
      "discriminator": [
        51,
        19,
        108,
        129,
        112,
        129,
        242,
        197
      ],
      "accounts": [
        {
          "name": "signer",
          "signer": true
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        }
      ],
      "args": []
    },
    {
      "name": "postCurve",
      "discriminator": [
        236,
        125,
        188,
        7,
        68,
        241,
        36,
        57
      ],
      "accounts": [
        {
          "name": "volAuthority",
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "market",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  97,
                  114,
                  107,
                  101,
                  116
                ]
              },
              {
                "kind": "const",
                "value": [
                  66,
                  84,
                  67
                ]
              }
            ]
          },
          "relations": [
            "expiry"
          ]
        },
        {
          "name": "priceUpdate"
        },
        {
          "name": "expiry",
          "writable": true
        }
      ],
      "args": [
        {
          "name": "mid",
          "type": {
            "array": [
              "u32",
              64
            ]
          }
        },
        {
          "name": "w",
          "type": {
            "array": [
              "u32",
              64
            ]
          }
        },
        {
          "name": "sRef",
          "type": "u64"
        }
      ]
    },
    {
      "name": "proposeAdmin",
      "discriminator": [
        121,
        214,
        199,
        212,
        87,
        39,
        117,
        234
      ],
      "accounts": [
        {
          "name": "admin",
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "newAdmin",
          "type": "pubkey"
        }
      ]
    },
    {
      "name": "recordSettlePrint",
      "discriminator": [
        104,
        226,
        137,
        249,
        227,
        218,
        101,
        213
      ],
      "accounts": [
        {
          "name": "market",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  97,
                  114,
                  107,
                  101,
                  116
                ]
              },
              {
                "kind": "const",
                "value": [
                  66,
                  84,
                  67
                ]
              }
            ]
          },
          "relations": [
            "expiry"
          ]
        },
        {
          "name": "expiry",
          "writable": true
        },
        {
          "name": "priceUpdate"
        }
      ],
      "args": []
    },
    {
      "name": "setKeys",
      "discriminator": [
        231,
        194,
        150,
        164,
        112,
        47,
        205,
        227
      ],
      "accounts": [
        {
          "name": "admin",
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "usdcMint"
        },
        {
          "name": "devWallet",
          "optional": true
        },
        {
          "name": "treasury",
          "optional": true
        }
      ],
      "args": [
        {
          "name": "guardian",
          "type": {
            "option": "pubkey"
          }
        },
        {
          "name": "volAuthority",
          "type": {
            "option": "pubkey"
          }
        }
      ]
    },
    {
      "name": "setOddsPaused",
      "discriminator": [
        169,
        23,
        179,
        247,
        32,
        18,
        223,
        115
      ],
      "accounts": [
        {
          "name": "volAuthority",
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "expiry",
          "writable": true
        }
      ],
      "args": [
        {
          "name": "flag",
          "type": "bool"
        }
      ]
    },
    {
      "name": "setParams",
      "discriminator": [
        27,
        234,
        178,
        52,
        147,
        2,
        187,
        141
      ],
      "accounts": [
        {
          "name": "admin",
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "pool",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  111,
                  111,
                  108
                ]
              }
            ]
          }
        }
      ],
      "args": [
        {
          "name": "params",
          "type": {
            "defined": {
              "name": "params"
            }
          }
        }
      ]
    },
    {
      "name": "settleExpiry",
      "discriminator": [
        75,
        119,
        150,
        43,
        240,
        9,
        203,
        127
      ],
      "accounts": [
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "pool",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  111,
                  111,
                  108
                ]
              }
            ]
          }
        },
        {
          "name": "market",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  97,
                  114,
                  107,
                  101,
                  116
                ]
              },
              {
                "kind": "const",
                "value": [
                  66,
                  84,
                  67
                ]
              }
            ]
          },
          "relations": [
            "expiry"
          ]
        },
        {
          "name": "expiry",
          "writable": true
        },
        {
          "name": "priceUpdate",
          "docs": [
            "`HermesUnique` reads the print from it; `PushEarliest` settles from the recorded print and ignores it. It is",
            "required in both modes because an `Option` would differ only on the test-money build."
          ]
        }
      ],
      "args": []
    },
    {
      "name": "stake",
      "discriminator": [
        206,
        176,
        202,
        18,
        200,
        209,
        179,
        108
      ],
      "accounts": [
        {
          "name": "rentPayer",
          "writable": true,
          "signer": true
        },
        {
          "name": "owner",
          "signer": true
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "pool",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  111,
                  111,
                  108
                ]
              }
            ]
          }
        },
        {
          "name": "tokenMint",
          "writable": true
        },
        {
          "name": "stake",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  116,
                  97,
                  107,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "owner"
              }
            ]
          }
        },
        {
          "name": "ownerLean",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "account",
                "path": "owner"
              },
              {
                "kind": "account",
                "path": "token2022Program"
              },
              {
                "kind": "account",
                "path": "tokenMint"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89
              ]
            }
          }
        },
        {
          "name": "token2022Program",
          "address": "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "amount",
          "type": "u64"
        }
      ]
    },
    {
      "name": "sweepDev",
      "discriminator": [
        72,
        254,
        253,
        7,
        103,
        26,
        239,
        45
      ],
      "accounts": [
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "pool",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  111,
                  111,
                  108
                ]
              }
            ]
          }
        },
        {
          "name": "usdcMint"
        },
        {
          "name": "vault",
          "writable": true
        },
        {
          "name": "devWallet",
          "writable": true
        },
        {
          "name": "tokenProgram"
        }
      ],
      "args": []
    },
    {
      "name": "unpauseOpen",
      "discriminator": [
        200,
        99,
        194,
        122,
        51,
        141,
        27,
        250
      ],
      "accounts": [
        {
          "name": "admin",
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        }
      ],
      "args": []
    },
    {
      "name": "unstake",
      "discriminator": [
        90,
        95,
        107,
        42,
        205,
        124,
        50,
        225
      ],
      "accounts": [
        {
          "name": "rentPayer",
          "writable": true,
          "signer": true
        },
        {
          "name": "owner",
          "signer": true
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "pool",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  111,
                  111,
                  108
                ]
              }
            ]
          }
        },
        {
          "name": "tokenMint",
          "writable": true
        },
        {
          "name": "stake",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  115,
                  116,
                  97,
                  107,
                  101
                ]
              },
              {
                "kind": "account",
                "path": "owner"
              }
            ]
          }
        },
        {
          "name": "ownerLean",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "account",
                "path": "owner"
              },
              {
                "kind": "account",
                "path": "token2022Program"
              },
              {
                "kind": "account",
                "path": "tokenMint"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89
              ]
            }
          }
        },
        {
          "name": "token2022Program",
          "address": "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"
        },
        {
          "name": "associatedTokenProgram",
          "address": "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "amount",
          "type": "u64"
        }
      ]
    },
    {
      "name": "voidExpiry",
      "discriminator": [
        35,
        229,
        89,
        99,
        32,
        98,
        20,
        132
      ],
      "accounts": [
        {
          "name": "pool",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  111,
                  111,
                  108
                ]
              }
            ]
          }
        },
        {
          "name": "market",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  97,
                  114,
                  107,
                  101,
                  116
                ]
              },
              {
                "kind": "const",
                "value": [
                  66,
                  84,
                  67
                ]
              }
            ]
          },
          "relations": [
            "expiry"
          ]
        },
        {
          "name": "expiry",
          "writable": true
        }
      ],
      "args": []
    },
    {
      "name": "withdrawLp",
      "discriminator": [
        225,
        221,
        45,
        211,
        49,
        60,
        51,
        163
      ],
      "accounts": [
        {
          "name": "admin",
          "signer": true,
          "relations": [
            "config"
          ]
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "pool",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  112,
                  111,
                  111,
                  108
                ]
              }
            ]
          }
        },
        {
          "name": "market",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  97,
                  114,
                  107,
                  101,
                  116
                ]
              },
              {
                "kind": "const",
                "value": [
                  66,
                  84,
                  67
                ]
              }
            ]
          }
        },
        {
          "name": "usdcMint"
        },
        {
          "name": "vault",
          "writable": true
        },
        {
          "name": "treasury",
          "writable": true
        },
        {
          "name": "tokenProgram"
        }
      ],
      "args": [
        {
          "name": "amount",
          "type": "u64"
        }
      ]
    }
  ],
  "accounts": [
    {
      "name": "config",
      "discriminator": [
        155,
        12,
        170,
        224,
        30,
        250,
        204,
        130
      ]
    },
    {
      "name": "expiry",
      "discriminator": [
        7,
        101,
        83,
        210,
        236,
        185,
        37,
        84
      ]
    },
    {
      "name": "market",
      "discriminator": [
        219,
        190,
        213,
        55,
        0,
        227,
        198,
        154
      ]
    },
    {
      "name": "pool",
      "discriminator": [
        241,
        154,
        109,
        4,
        17,
        177,
        109,
        188
      ]
    },
    {
      "name": "position",
      "discriminator": [
        170,
        188,
        143,
        228,
        122,
        64,
        247,
        208
      ]
    },
    {
      "name": "stake",
      "discriminator": [
        150,
        197,
        176,
        29,
        55,
        132,
        112,
        149
      ]
    },
    {
      "name": "user",
      "discriminator": [
        159,
        117,
        95,
        227,
        239,
        151,
        58,
        236
      ]
    }
  ],
  "events": [
    {
      "name": "claimed",
      "discriminator": [
        217,
        192,
        123,
        72,
        108,
        150,
        248,
        33
      ]
    }
  ],
  "errors": [
    {
      "code": 6000,
      "name": "paused",
      "msg": "Opening is paused."
    },
    {
      "code": 6001,
      "name": "oddsPaused",
      "msg": "This date is paused while the chance is updated."
    },
    {
      "code": 6002,
      "name": "entryClosed",
      "msg": "This date is closed for new positions."
    },
    {
      "code": 6003,
      "name": "curveStale",
      "msg": "The options feed is too old to price this."
    },
    {
      "code": 6004,
      "name": "spotStale",
      "msg": "The price is too old."
    },
    {
      "code": 6005,
      "name": "spotConfWide",
      "msg": "The price is too uncertain right now."
    },
    {
      "code": 6006,
      "name": "priceNotPositive",
      "msg": "The price is not positive."
    },
    {
      "code": 6007,
      "name": "wrongFeed",
      "msg": "The price account is not the pinned BTC feed."
    },
    {
      "code": 6008,
      "name": "notFullyVerified",
      "msg": "The price update is not fully verified."
    },
    {
      "code": 6009,
      "name": "outsideLadder",
      "msg": "This strike is outside the ladder at the current price."
    },
    {
      "code": 6010,
      "name": "outsideBand",
      "msg": "The chance for this strike is outside the listed band."
    },
    {
      "code": 6011,
      "name": "envelopeFail",
      "msg": "The posted chance is outside what the price allows."
    },
    {
      "code": 6012,
      "name": "payoutBelowMin",
      "msg": "The payout fell below your minimum."
    },
    {
      "code": 6013,
      "name": "stakeTooSmall",
      "msg": "The stake is below the minimum."
    },
    {
      "code": 6014,
      "name": "ticketCap",
      "msg": "This position is larger than one ticket may be."
    },
    {
      "code": 6015,
      "name": "bucketFull",
      "msg": "This strike is full."
    },
    {
      "code": 6016,
      "name": "expiryCapReached",
      "msg": "This date has reached its limit."
    },
    {
      "code": 6017,
      "name": "poolCap",
      "msg": "The house has reached its limit across all dates."
    },
    {
      "code": 6018,
      "name": "rateLimit",
      "msg": "The curve moved faster than the rate limit allows."
    },
    {
      "code": 6019,
      "name": "curveInvalid",
      "msg": "The curve breaks a bound."
    },
    {
      "code": 6020,
      "name": "sRefOffSpot",
      "msg": "The curve spot is too far from the price."
    },
    {
      "code": 6021,
      "name": "badSchedule",
      "msg": "The expiry is not 08:00 UTC within eight days."
    },
    {
      "code": 6022,
      "name": "badStep",
      "msg": "The strike step is not in the allowed set."
    },
    {
      "code": 6023,
      "name": "baseOffSpot",
      "msg": "The ladder is not centred on the price."
    },
    {
      "code": 6024,
      "name": "notSettleable",
      "msg": "This expiry cannot be settled now."
    },
    {
      "code": 6025,
      "name": "printOutsideWindow",
      "msg": "The price print is outside the settle window."
    },
    {
      "code": 6026,
      "name": "printNotEarlier",
      "msg": "A print recorded earlier already stands."
    },
    {
      "code": 6027,
      "name": "recordClosed",
      "msg": "The record window is closed."
    },
    {
      "code": 6028,
      "name": "alreadySettled",
      "msg": "This expiry is already settled."
    },
    {
      "code": 6029,
      "name": "notFinal",
      "msg": "This expiry is not settled yet."
    },
    {
      "code": 6030,
      "name": "wrongClaimAccounts",
      "msg": "The claim accounts do not match the outcome."
    },
    {
      "code": 6031,
      "name": "voidTooEarly",
      "msg": "This expiry cannot be voided yet."
    },
    {
      "code": 6032,
      "name": "expiryNotEmpty",
      "msg": "This expiry still has positions."
    },
    {
      "code": 6033,
      "name": "expiryListIncomplete",
      "msg": "The list of open expiries is incomplete or repeats one."
    },
    {
      "code": 6034,
      "name": "faucetCooldown",
      "msg": "The faucet is cooling down."
    },
    {
      "code": 6035,
      "name": "modeNotAllowed",
      "msg": "This mode is not allowed here."
    },
    {
      "code": 6036,
      "name": "immutable",
      "msg": "This value can no longer be changed that way."
    },
    {
      "code": 6037,
      "name": "keysUnset",
      "msg": "The dev wallet and treasury are not set yet."
    },
    {
      "code": 6038,
      "name": "outOfBounds",
      "msg": "A value is outside its allowed bounds."
    },
    {
      "code": 6039,
      "name": "overflow",
      "msg": "Arithmetic overflow."
    },
    {
      "code": 6040,
      "name": "invariant",
      "msg": "An internal check failed."
    },
    {
      "code": 6041,
      "name": "signatureInstructionMissing",
      "msg": "The signed price is missing its ed25519 instruction at index 0."
    },
    {
      "code": 6042,
      "name": "lazerPayloadInvalid",
      "msg": "The signed price could not be decoded."
    },
    {
      "code": 6043,
      "name": "spotAccountsMissing",
      "msg": "The spot accounts of this market were not passed."
    },
    {
      "code": 6044,
      "name": "stakeNotEmpty",
      "msg": "Unstake and claim your rewards first."
    }
  ],
  "types": [
    {
      "name": "claimed",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "position",
            "type": "pubkey"
          },
          {
            "name": "expiry",
            "type": "pubkey"
          },
          {
            "name": "seq",
            "type": "u64"
          },
          {
            "name": "outcome",
            "type": "u8"
          },
          {
            "name": "amount",
            "type": "u64"
          },
          {
            "name": "mint",
            "type": "u128"
          },
          {
            "name": "stake",
            "type": "u64"
          },
          {
            "name": "payout",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "config",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "admin",
            "type": "pubkey"
          },
          {
            "name": "pendingAdmin",
            "type": "pubkey"
          },
          {
            "name": "guardian",
            "type": "pubkey"
          },
          {
            "name": "volAuthority",
            "type": "pubkey"
          },
          {
            "name": "devWallet",
            "type": "pubkey"
          },
          {
            "name": "usdcMint",
            "type": "pubkey"
          },
          {
            "name": "vault",
            "type": "pubkey"
          },
          {
            "name": "tokenMint",
            "type": "pubkey"
          },
          {
            "name": "treasury",
            "type": "pubkey"
          },
          {
            "name": "params",
            "type": {
              "defined": {
                "name": "params"
              }
            }
          },
          {
            "name": "pausedOpen",
            "type": "bool"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "expiry",
      "serialization": "bytemuck",
      "repr": {
        "kind": "c"
      },
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "liab",
            "type": {
              "array": [
                "u64",
                65
              ]
            }
          },
          {
            "name": "winBasis",
            "type": {
              "array": [
                "u64",
                65
              ]
            }
          },
          {
            "name": "winStake",
            "type": {
              "array": [
                "u64",
                65
              ]
            }
          },
          {
            "name": "bucketAbove",
            "type": {
              "array": [
                "u64",
                64
              ]
            }
          },
          {
            "name": "bucketBelow",
            "type": {
              "array": [
                "u64",
                64
              ]
            }
          },
          {
            "name": "mid",
            "type": {
              "array": [
                "u32",
                64
              ]
            }
          },
          {
            "name": "w",
            "type": {
              "array": [
                "u32",
                64
              ]
            }
          },
          {
            "name": "ts",
            "type": "i64"
          },
          {
            "name": "base",
            "type": "u64"
          },
          {
            "name": "step",
            "type": "u64"
          },
          {
            "name": "sRef",
            "type": "u64"
          },
          {
            "name": "curveTs",
            "type": "i64"
          },
          {
            "name": "premiums",
            "type": "u64"
          },
          {
            "name": "exposure",
            "type": "u64"
          },
          {
            "name": "totalBasis",
            "type": "u64"
          },
          {
            "name": "settlePrice",
            "type": "i64"
          },
          {
            "name": "settlePublishTime",
            "type": "i64"
          },
          {
            "name": "settleConf",
            "type": "u64"
          },
          {
            "name": "rateE",
            "type": "u64"
          },
          {
            "name": "feeWin",
            "type": "u64"
          },
          {
            "name": "carve",
            "type": "u64"
          },
          {
            "name": "recordPrice",
            "type": "i64"
          },
          {
            "name": "recordPublishTime",
            "type": "i64"
          },
          {
            "name": "recordConf",
            "type": "u64"
          },
          {
            "name": "owed",
            "type": "u64"
          },
          {
            "name": "nOpen",
            "type": "u32"
          },
          {
            "name": "fWinPpm",
            "type": "u32"
          },
          {
            "name": "cLossPpm",
            "type": "u32"
          },
          {
            "name": "settleGraceS",
            "type": "u32"
          },
          {
            "name": "reserved",
            "type": "u32"
          },
          {
            "name": "status",
            "type": "u8"
          },
          {
            "name": "oddsPaused",
            "type": "u8"
          },
          {
            "name": "iStar",
            "type": "u8"
          },
          {
            "name": "bump",
            "type": "u8"
          },
          {
            "name": "market",
            "type": "pubkey"
          }
        ]
      }
    },
    {
      "name": "market",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "symbol",
            "type": {
              "array": [
                "u8",
                8
              ]
            }
          },
          {
            "name": "coreFeedId",
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "pushAccount",
            "type": "pubkey"
          },
          {
            "name": "lazerFeedId",
            "type": "u32"
          },
          {
            "name": "spotSource",
            "type": {
              "defined": {
                "name": "spotSource"
              }
            }
          },
          {
            "name": "settleMode",
            "type": {
              "defined": {
                "name": "settleMode"
              }
            }
          },
          {
            "name": "settleMaxConfBp",
            "type": "u32"
          },
          {
            "name": "settleWindowS",
            "type": "u32"
          },
          {
            "name": "expo",
            "type": "i32"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "params",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "alphaPpm",
            "type": "u32"
          },
          {
            "name": "betaPpm",
            "type": "u32"
          },
          {
            "name": "gammaPpm",
            "type": "u32"
          },
          {
            "name": "kappaPpm",
            "type": "u32"
          },
          {
            "name": "pMinPpm",
            "type": "u32"
          },
          {
            "name": "pMaxPpm",
            "type": "u32"
          },
          {
            "name": "wMaxPpm",
            "type": "u32"
          },
          {
            "name": "fWinPpm",
            "type": "u32"
          },
          {
            "name": "cLossPpm",
            "type": "u32"
          },
          {
            "name": "cutoffS",
            "type": "u32"
          },
          {
            "name": "curveMaxAgeS",
            "type": "u32"
          },
          {
            "name": "rateLimitPpm",
            "type": "u32"
          },
          {
            "name": "settleGraceS",
            "type": "u32"
          },
          {
            "name": "faucetCooldownS",
            "type": "u32"
          },
          {
            "name": "lStar",
            "type": "u64"
          },
          {
            "name": "minStake",
            "type": "u64"
          },
          {
            "name": "r0",
            "type": "u64"
          },
          {
            "name": "sP",
            "type": "u64"
          },
          {
            "name": "hFlat",
            "type": "u64"
          },
          {
            "name": "faucetAmount",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "pool",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "e",
            "type": "u64"
          },
          {
            "name": "r",
            "type": "u64"
          },
          {
            "name": "eRef",
            "type": "u64"
          },
          {
            "name": "premiumsOpen",
            "type": "u64"
          },
          {
            "name": "unclaimed",
            "type": "u64"
          },
          {
            "name": "stakerPool",
            "type": "u64"
          },
          {
            "name": "stakerCarry",
            "type": "u64"
          },
          {
            "name": "devAccrued",
            "type": "u64"
          },
          {
            "name": "h",
            "type": "u128"
          },
          {
            "name": "totalMinted",
            "type": "u128"
          },
          {
            "name": "stakedTotal",
            "type": "u128"
          },
          {
            "name": "accRewardPerToken",
            "type": "u128"
          },
          {
            "name": "nOpenExpiries",
            "type": "u16"
          },
          {
            "name": "nLiveExpiries",
            "type": "u16"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "position",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "expiry",
            "type": "pubkey"
          },
          {
            "name": "rentPayer",
            "type": "pubkey"
          },
          {
            "name": "stake",
            "type": "u64"
          },
          {
            "name": "payout",
            "type": "u64"
          },
          {
            "name": "qPpm",
            "type": "u32"
          },
          {
            "name": "pSidePpm",
            "type": "u32"
          },
          {
            "name": "wPpm",
            "type": "u32"
          },
          {
            "name": "basis",
            "type": "u64"
          },
          {
            "name": "spotOpen",
            "type": "u64"
          },
          {
            "name": "openedTs",
            "type": "i64"
          },
          {
            "name": "seq",
            "type": "u64"
          },
          {
            "name": "side",
            "type": "u8"
          },
          {
            "name": "strikeIdx",
            "type": "u8"
          },
          {
            "name": "status",
            "type": "u8"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "priceFeedMessage",
      "repr": {
        "kind": "c"
      },
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "feedId",
            "docs": [
              "`FeedId` but avoid the type alias because of compatibility issues with Anchor's `idl-build` feature."
            ],
            "type": {
              "array": [
                "u8",
                32
              ]
            }
          },
          {
            "name": "price",
            "type": "i64"
          },
          {
            "name": "conf",
            "type": "u64"
          },
          {
            "name": "exponent",
            "type": "i32"
          },
          {
            "name": "publishTime",
            "docs": [
              "The timestamp of this price update in seconds"
            ],
            "type": "i64"
          },
          {
            "name": "prevPublishTime",
            "docs": [
              "The timestamp of the previous price update. This field is intended to allow users to",
              "identify the single unique price update for any moment in time:",
              "for any time t, the unique update is the one such that prev_publish_time < t <= publish_time.",
              "",
              "Note that there may not be such an update while we are migrating to the new message-sending logic,",
              "as some price updates on pythnet may not be sent to other chains (because the message-sending",
              "logic may not have triggered). We can solve this problem by making the message-sending mandatory",
              "(which we can do once publishers have migrated over).",
              "",
              "Additionally, this field may be equal to publish_time if the message is sent on a slot where",
              "where the aggregation was unsuccesful. This problem will go away once all publishers have",
              "migrated over to a recent version of pyth-agent."
            ],
            "type": "i64"
          },
          {
            "name": "emaPrice",
            "type": "i64"
          },
          {
            "name": "emaConf",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "priceUpdateV2",
      "docs": [
        "A price update account. This account is used by the Pyth Receiver program to store a verified price update from a Pyth price feed.",
        "It contains:",
        "- `write_authority`: The write authority for this account. This authority can close this account to reclaim rent or update the account to contain a different price update.",
        "- `verification_level`: The [`VerificationLevel`] of this price update. This represents how many Wormhole guardian signatures have been verified for this price update.",
        "- `price_message`: The actual price update.",
        "- `posted_slot`: The slot at which this price update was posted."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "writeAuthority",
            "type": "pubkey"
          },
          {
            "name": "verificationLevel",
            "type": {
              "defined": {
                "name": "verificationLevel"
              }
            }
          },
          {
            "name": "priceMessage",
            "type": {
              "defined": {
                "name": "priceFeedMessage"
              }
            }
          },
          {
            "name": "postedSlot",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "settleMode",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "hermesUnique"
          },
          {
            "name": "pushEarliest"
          }
        ]
      }
    },
    {
      "name": "spotSource",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "pushAccount",
            "fields": [
              {
                "name": "maxAgeS",
                "type": "u32"
              },
              {
                "name": "maxConfBp",
                "type": "u32"
              }
            ]
          },
          {
            "name": "lazer",
            "fields": [
              {
                "name": "windowS",
                "type": "u32"
              }
            ]
          }
        ]
      }
    },
    {
      "name": "stake",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "amount",
            "type": "u128"
          },
          {
            "name": "accSnapshot",
            "type": "u128"
          },
          {
            "name": "pending",
            "type": "u64"
          },
          {
            "name": "rentPayer",
            "type": "pubkey"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "user",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "owner",
            "type": "pubkey"
          },
          {
            "name": "nextSeq",
            "type": "u64"
          },
          {
            "name": "faucetAt",
            "type": "i64"
          },
          {
            "name": "bump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "verificationLevel",
      "docs": [
        "Pyth price updates are bridged to all blockchains via Wormhole.",
        "Using the price updates on another chain requires verifying the signatures of the Wormhole guardians.",
        "The usual process is to check the signatures for two thirds of the total number of guardians, but this can be cumbersome on Solana because of the transaction size limits,",
        "so we also allow for partial verification.",
        "",
        "This enum represents how much a price update has been verified:",
        "- If `Full`, we have verified the signatures for two thirds of the current guardians.",
        "- If `Partial`, only `num_signatures` guardian signatures have been checked.",
        "",
        "# Warning",
        "Using partially verified price updates is dangerous, as it lowers the threshold of guardians that need to collude to produce a malicious price update."
      ],
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "partial",
            "fields": [
              {
                "name": "numSignatures",
                "type": "u8"
              }
            ]
          },
          {
            "name": "full"
          }
        ]
      }
    }
  ],
  "constants": [
    {
      "name": "configSeed",
      "type": "bytes",
      "value": "[99, 111, 110, 102, 105, 103]"
    },
    {
      "name": "expirySeed",
      "type": "bytes",
      "value": "[101, 120, 112, 105, 114, 121]"
    },
    {
      "name": "leanSeed",
      "type": "bytes",
      "value": "[108, 101, 97, 110]"
    },
    {
      "name": "marketSeed",
      "type": "bytes",
      "value": "[109, 97, 114, 107, 101, 116]"
    },
    {
      "name": "marketSymbol",
      "type": "bytes",
      "value": "[66, 84, 67]"
    },
    {
      "name": "musdcSeed",
      "type": "bytes",
      "value": "[109, 117, 115, 100, 99]"
    },
    {
      "name": "poolSeed",
      "type": "bytes",
      "value": "[112, 111, 111, 108]"
    },
    {
      "name": "positionSeed",
      "type": "bytes",
      "value": "[112, 111, 115]"
    },
    {
      "name": "stakeSeed",
      "type": "bytes",
      "value": "[115, 116, 97, 107, 101]"
    },
    {
      "name": "userSeed",
      "type": "bytes",
      "value": "[117, 115, 101, 114]"
    },
    {
      "name": "vaultSeed",
      "type": "bytes",
      "value": "[118, 97, 117, 108, 116]"
    }
  ]
};
