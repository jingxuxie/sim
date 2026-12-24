module testbench;
    reg [3:0] depressed;
    wire ledg_n, parity;
    integer i;
    fixture dut(~depressed[0], depressed[1], depressed[2], depressed[3], ledg_n, parity);
    initial begin
        for (i = 0; i < 16; i = i + 1) begin
            depressed = i;
            #1;
            $display("%04b %b %b", depressed, ledg_n, parity);
        end
    end
endmodule
