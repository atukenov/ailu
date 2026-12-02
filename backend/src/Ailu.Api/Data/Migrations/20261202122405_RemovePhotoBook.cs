using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Ailu.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class RemovePhotoBook : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // The photo book is gone (Lev, 2026-12-02). An order someone may already have paid for is kept, as a
            // plain copy the app no longer reads, so the team can still finish or refund it by hand. Books,
            // their spreads and cancelled or unpaid orders hold nothing that isn't in the memories already.
            migrationBuilder.Sql("""
                DO $$
                BEGIN
                    IF EXISTS (SELECT 1 FROM "PhotoBookOrders" WHERE "Status" NOT IN ('AwaitingPayment', 'Cancelled')) THEN
                        CREATE TABLE IF NOT EXISTS "PhotoBookOrdersArchive" AS
                            SELECT * FROM "PhotoBookOrders" WHERE "Status" NOT IN ('AwaitingPayment', 'Cancelled');
                    END IF;
                END $$;
                """);

            migrationBuilder.DropTable(
                name: "PhotoBookOrders");

            migrationBuilder.DropTable(
                name: "PhotoBookSpreads");

            migrationBuilder.DropTable(
                name: "PhotoBooks");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "PhotoBooks",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    CoupleId = table.Column<Guid>(type: "uuid", nullable: false),
                    CoverPhotoId = table.Column<Guid>(type: "uuid", nullable: true),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    Subtitle = table.Column<string>(type: "character varying(80)", maxLength: 80, nullable: true),
                    Title = table.Column<string>(type: "character varying(80)", maxLength: 80, nullable: false),
                    UpdatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    Year = table.Column<int>(type: "integer", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_PhotoBooks", x => x.Id);
                    table.ForeignKey(
                        name: "FK_PhotoBooks_Couples_CoupleId",
                        column: x => x.CoupleId,
                        principalTable: "Couples",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "PhotoBookOrders",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    Address = table.Column<string>(type: "character varying(250)", maxLength: 250, nullable: true),
                    BookId = table.Column<Guid>(type: "uuid", nullable: false),
                    CancelledAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    City = table.Column<string>(type: "character varying(60)", maxLength: 60, nullable: true),
                    Comment = table.Column<string>(type: "character varying(250)", maxLength: 250, nullable: true),
                    Content = table.Column<string>(type: "jsonb", nullable: false),
                    CoupleId = table.Column<Guid>(type: "uuid", nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    DeliveredAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    OrderedById = table.Column<Guid>(type: "uuid", nullable: false),
                    PaidAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    PaymentNote = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: true),
                    Phone = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: true),
                    PriceKzt = table.Column<int>(type: "integer", nullable: false),
                    PrintJobId = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: true),
                    RecipientName = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: true),
                    ShippedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    Status = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    SubmittedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    TrackingNumber = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: true),
                    Year = table.Column<int>(type: "integer", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_PhotoBookOrders", x => x.Id);
                    table.ForeignKey(
                        name: "FK_PhotoBookOrders_Couples_CoupleId",
                        column: x => x.CoupleId,
                        principalTable: "Couples",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_PhotoBookOrders_PhotoBooks_BookId",
                        column: x => x.BookId,
                        principalTable: "PhotoBooks",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_PhotoBookOrders_Users_OrderedById",
                        column: x => x.OrderedById,
                        principalTable: "Users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "PhotoBookSpreads",
                columns: table => new
                {
                    BookId = table.Column<Guid>(type: "uuid", nullable: false),
                    Position = table.Column<int>(type: "integer", nullable: false),
                    Date = table.Column<DateOnly>(type: "date", nullable: true),
                    Layout = table.Column<string>(type: "character varying(10)", maxLength: 10, nullable: false),
                    MemoryId = table.Column<Guid>(type: "uuid", nullable: true),
                    PhotoIds = table.Column<Guid[]>(type: "uuid[]", nullable: false),
                    Text = table.Column<string>(type: "character varying(1000)", maxLength: 1000, nullable: true),
                    Title = table.Column<string>(type: "character varying(250)", maxLength: 250, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_PhotoBookSpreads", x => new { x.BookId, x.Position });
                    table.ForeignKey(
                        name: "FK_PhotoBookSpreads_PhotoBooks_BookId",
                        column: x => x.BookId,
                        principalTable: "PhotoBooks",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_PhotoBookOrders_BookId",
                table: "PhotoBookOrders",
                column: "BookId",
                unique: true,
                filter: "\"Status\" = 'AwaitingPayment'");

            migrationBuilder.CreateIndex(
                name: "IX_PhotoBookOrders_CoupleId",
                table: "PhotoBookOrders",
                column: "CoupleId");

            migrationBuilder.CreateIndex(
                name: "IX_PhotoBookOrders_OrderedById",
                table: "PhotoBookOrders",
                column: "OrderedById");

            migrationBuilder.CreateIndex(
                name: "IX_PhotoBookOrders_PrintJobId",
                table: "PhotoBookOrders",
                column: "PrintJobId",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_PhotoBookOrders_Status",
                table: "PhotoBookOrders",
                column: "Status");

            migrationBuilder.CreateIndex(
                name: "IX_PhotoBooks_CoupleId_Year",
                table: "PhotoBooks",
                columns: new[] { "CoupleId", "Year" },
                unique: true);
        }
    }
}
