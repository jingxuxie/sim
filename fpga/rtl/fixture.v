// iCEBreaker V1.0e, intact keypad. LEDG is active low. P2_7 drives D8.
module fixture(input button_n, input key1, key2, key3,
               output ledg_n, output parity);
    assign ledg_n = button_n;
    assign parity = (~button_n) ^ key1 ^ key2 ^ key3;
endmodule
